//! A Developer DNA's archetype and scores (Table 4-10, Table 4-11), from the figures of the
//! user's own activity ([`super::read`]). The archetype is the first of Table 4-10 that holds,
//! the rarest first, and the others that hold come after it, so that the same figures on the
//! same day always give the same DNA, as a personality does (FR-ARCH-02). Each names the
//! figures it comes from, which the UI words (`src/app/dna/messages.ts`), as the card does
//! ([`crate::card`]), so that only the server tells them.

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::TimeDelta;
use serde_json::{Value, json};

use crate::personality::{Rule, night, percent, weekend, years};

/// How many archetypes there are, The Free Spirit with them, as a card numbers them, such as
/// "No. 6 of 13".
pub(crate) const ARCHETYPES: u64 = 13;

// The thresholds of Table 4-10.
const ARCHITECT_STARS: u64 = 500;
const ARCHITECT_COMMITS: u64 = 100;
const SHIPMASTER_RELEASES: u64 = 12;
const REVIEWER_REVIEWS: u64 = 50;
/// The fewest commits, pull requests and reviews in all that a share of them is told of.
const MIN_WORK: u64 = 50;
const HERO_PERCENT: u64 = 50;
const BUG_HUNTER_ISSUES: u64 = 25;
const MIN_PUSHES: u64 = 20;
const NIGHT_PERCENT: u64 = 30;
const POLYGLOT_LANGUAGES: u64 = 5;
const POLYGLOT_PERCENT: u64 = 5;
const MIN_CONTRIBUTIONS: u64 = 50;
const WEEKEND_PERCENT: u64 = 40;
const MACHINE_WEEKS: u64 = 48;
const EXPLORER_REPOSITORIES: u64 = 15;
/// How recent a push to an old repository is, for The Guardian, in days.
const RECENT_DAYS: i64 = 30;
const LONE_WOLF_PERCENT: u64 = 90;

/// The fewest commits that a share of them is told of, and the fewest commits, pull requests
/// and reviews, as for a repository's scores (Table 4-11).
const MIN_COMMITS: u64 = 20;

/// What the user did in the last 52 weeks, as their DNA is told from it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Figures {
    /// Contributions in each week, oldest first, as GitHub's calendar counts them.
    pub(crate) weeks: Vec<u64>,
    /// Contributions on each day of the week, Sunday first.
    pub(crate) weekdays: [u64; 7],
    /// Pushes in the last 90 days by day of the week, Sunday first, and hour, in the browser's
    /// time zone, if they could be read.
    pub(crate) hours: Option<[[u64; 24]; 7]>,
    /// The repositories contributed to, with what went to each.
    pub(crate) repositories: Vec<Contributed>,
    /// Merged pull requests of theirs that closed issues, of the latest 100.
    pub(crate) fixes: u64,
    /// Releases published in their own repositories, not drafts, and whether there may be
    /// more than BuhTig reads.
    pub(crate) releases: u64,
    pub(crate) more_releases: bool,
    /// The stars of their most starred public repository that is not a fork, if they own one.
    pub(crate) stars: Option<u64>,
    /// Their own repositories that are not forks, the last pushed to first.
    pub(crate) owned: Vec<Owned>,
}

/// A repository contributed to, and what went to it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Contributed {
    /// `owner/repo`, as GitHub spells it.
    pub(crate) name: String,
    /// Whether the user owns it.
    pub(crate) own: bool,
    pub(crate) public: bool,
    /// Its primary language, if GitHub tells one.
    pub(crate) language: Option<String>,
    pub(crate) commits: u64,
    pub(crate) pulls: u64,
    pub(crate) reviews: u64,
    pub(crate) issues: u64,
}

impl Contributed {
    /// Its commits, pull requests and reviews, which say whose code the user worked on.
    fn work(&self) -> u64 {
        self.commits + self.pulls + self.reviews
    }
}

/// One of the user's own repositories.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Owned {
    pub(crate) created_at: DateTimeUtc,
    pub(crate) pushed_at: Option<DateTimeUtc>,
}

impl Figures {
    pub(crate) fn commits(&self) -> u64 {
        self.repositories
            .iter()
            .map(|repository| repository.commits)
            .sum()
    }

    pub(crate) fn pulls(&self) -> u64 {
        self.repositories
            .iter()
            .map(|repository| repository.pulls)
            .sum()
    }

    pub(crate) fn reviews(&self) -> u64 {
        self.repositories
            .iter()
            .map(|repository| repository.reviews)
            .sum()
    }

    pub(crate) fn issues(&self) -> u64 {
        self.repositories
            .iter()
            .map(|repository| repository.issues)
            .sum()
    }

    /// All their contributions, as the calendar counts them.
    pub(crate) fn contributions(&self) -> u64 {
        self.weeks.iter().sum()
    }

    /// How many of the weeks had contributions.
    pub(crate) fn active_weeks(&self) -> u64 {
        self.weeks.iter().filter(|count| **count > 0).count() as u64
    }

    /// The commits, pull requests and reviews of the repositories that `which` picks.
    fn work(&self, which: impl Fn(&Contributed) -> bool) -> u64 {
        self.repositories
            .iter()
            .filter(|repository| which(repository))
            .map(Contributed::work)
            .sum()
    }

    /// The languages that their commits went to, each with its commits, the most first,
    /// and those of a name first among equals.
    pub(crate) fn languages(&self) -> Vec<(String, u64)> {
        let mut languages: Vec<(String, u64)> = Vec::new();
        for repository in &self.repositories {
            let Some(language) = &repository.language else {
                continue;
            };
            if repository.commits == 0 {
                continue;
            }
            match languages.iter_mut().find(|(name, _)| name == language) {
                Some((_, commits)) => *commits += repository.commits,
                None => languages.push((language.clone(), repository.commits)),
            }
        }
        languages.sort_by(|(a, x), (b, y)| y.cmp(x).then_with(|| a.cmp(b)));
        languages
    }
}

/// An archetype of Table 4-10, with the figures it comes from.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Archetype {
    /// A repository of theirs has `stars`, and they made `commits` to their own.
    Architect {
        stars: u64,
        commits: u64,
    },
    /// `releases` published, or more if `more`.
    Shipmaster {
        releases: u64,
        more: bool,
    },
    /// `reviews` of pull requests, more than the `pulls` they opened.
    Reviewer {
        reviews: u64,
        pulls: u64,
    },
    /// `others` of their `work` (commits, pull requests and reviews) went to others' public
    /// repositories.
    OpenSourceHero {
        others: u64,
        work: u64,
    },
    /// `issues` opened, and `fixes`, merged pull requests that closed issues.
    BugHunter {
        issues: u64,
        fixes: u64,
    },
    /// `night` of their `pushes` in the last 90 days were from 22:00 to 06:00.
    NightOwl {
        night: u64,
        pushes: u64,
    },
    /// `languages` with 5% or more of their commits each.
    Polyglot {
        languages: u64,
    },
    /// `weekend` of their `contributions` were on a Saturday or a Sunday.
    WeekendWarrior {
        weekend: u64,
        contributions: u64,
    },
    /// Contributions in `weeks` of the last `of`.
    Machine {
        weeks: u64,
        of: u64,
    },
    /// Contributions to `repositories`.
    Explorer {
        repositories: u64,
    },
    /// A repository of theirs created `years` ago was pushed to in the last 30 days.
    Guardian {
        years: u64,
    },
    /// `own` of their `work` was in their own repositories.
    LoneWolf {
        own: u64,
        work: u64,
    },
    FreeSpirit,
}

/// A score of Table 4-11, from 0 to 100%, with the figures it comes from.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Score {
    /// `weeks` of the last `of` had contributions.
    Consistency { weeks: u64, of: u64 },
    /// `others` of their `commits` went to other repositories than the one with the most.
    Exploration { others: u64, commits: u64 },
    /// `others` of their `work` was in others' repositories.
    Collaboration { others: u64, work: u64 },
}

/// A user's DNA: their archetype, the others that hold, in their order, and their scores.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Dna {
    pub(crate) archetype: Archetype,
    pub(crate) also: Vec<Archetype>,
    pub(crate) scores: Vec<Score>,
}

/// The DNA of `figures`, as of `now`.
pub(crate) fn dna(figures: &Figures, now: DateTimeUtc) -> Dna {
    let mut held: Vec<Archetype> = RULES.iter().filter_map(|rule| rule(figures, now)).collect();
    let archetype = match held.is_empty() {
        true => Archetype::FreeSpirit,
        false => held.remove(0),
    };
    Dna {
        archetype,
        also: held,
        scores: scores(figures),
    }
}

/// Whether `part` is `percent`% of `whole` or more, without rounding.
fn share(part: u64, whole: u64, percent: u64) -> bool {
    part.saturating_mul(100) >= whole.saturating_mul(percent)
}

const RULES: [Rule<Figures, Archetype>; 12] = [
    // The Architect: a public repository of their own, not a fork, with 500 stars or more,
    // and 100 commits or more to their own repositories.
    |figures, _| {
        let stars = figures.stars?;
        let commits = figures
            .repositories
            .iter()
            .filter(|repository| repository.own)
            .map(|repository| repository.commits)
            .sum();
        (stars >= ARCHITECT_STARS && commits >= ARCHITECT_COMMITS)
            .then_some(Archetype::Architect { stars, commits })
    },
    // The Shipmaster: 12 releases or more.
    |figures, _| {
        let releases = figures.releases;
        (releases >= SHIPMASTER_RELEASES).then_some(Archetype::Shipmaster {
            releases,
            more: figures.more_releases,
        })
    },
    // The Reviewer: 50 reviews or more, more than the pull requests they opened.
    |figures, _| {
        let (reviews, pulls) = (figures.reviews(), figures.pulls());
        (reviews >= REVIEWER_REVIEWS && reviews > pulls)
            .then_some(Archetype::Reviewer { reviews, pulls })
    },
    // The Open Source Hero: half or more of 50 or more went to others' public repositories.
    |figures, _| {
        let work = figures.work(|_| true);
        let others = figures.work(|repository| !repository.own && repository.public);
        (work >= MIN_WORK && share(others, work, HERO_PERCENT))
            .then_some(Archetype::OpenSourceHero { others, work })
    },
    // The Bug Hunter: issues opened and pull requests that closed issues, 25 or more.
    |figures, _| {
        let (issues, fixes) = (figures.issues(), figures.fixes);
        (issues + fixes >= BUG_HUNTER_ISSUES).then_some(Archetype::BugHunter { issues, fixes })
    },
    // The Night Owl: 30% or more of 20 pushes or more, from 22:00 to 06:00.
    |figures, _| {
        let (night, pushes) = night(figures.hours.as_ref()?);
        (pushes >= MIN_PUSHES && share(night, pushes, NIGHT_PERCENT))
            .then_some(Archetype::NightOwl { night, pushes })
    },
    // The Polyglot: 5 languages or more, each with 5% or more of 20 commits or more.
    |figures, _| {
        let commits = figures.commits();
        if commits < MIN_COMMITS {
            return None;
        }
        let languages = figures
            .languages()
            .iter()
            .filter(|(_, count)| share(*count, commits, POLYGLOT_PERCENT))
            .count() as u64;
        (languages >= POLYGLOT_LANGUAGES).then_some(Archetype::Polyglot { languages })
    },
    // The Weekend Warrior: 40% or more of 50 contributions or more on Saturdays and Sundays.
    |figures, _| {
        let (weekend, contributions) = weekend(&figures.weekdays);
        (contributions >= MIN_CONTRIBUTIONS && share(weekend, contributions, WEEKEND_PERCENT))
            .then_some(Archetype::WeekendWarrior {
                weekend,
                contributions,
            })
    },
    // The Machine: contributions in 48 weeks or more.
    |figures, _| {
        let weeks = figures.active_weeks();
        (weeks >= MACHINE_WEEKS).then_some(Archetype::Machine {
            weeks,
            of: figures.weeks.len() as u64,
        })
    },
    // The Explorer: contributions to 15 repositories or more.
    |figures, _| {
        let repositories = figures.repositories.len() as u64;
        (repositories >= EXPLORER_REPOSITORIES).then_some(Archetype::Explorer { repositories })
    },
    // The Guardian: a repository of theirs, 5 years old or more, pushed to in the last 30
    // days, the oldest of them.
    |figures, now| {
        figures
            .owned
            .iter()
            .filter(|owned| {
                owned
                    .pushed_at
                    .is_some_and(|pushed| now - pushed < TimeDelta::days(RECENT_DAYS))
            })
            .filter_map(|owned| years(owned.created_at, now))
            .max()
            .map(|years| Archetype::Guardian { years })
    },
    // The Lone Wolf: 90% or more of 50 or more in their own repositories.
    |figures, _| {
        let work = figures.work(|_| true);
        let own = figures.work(|repository| repository.own);
        (work >= MIN_WORK && share(own, work, LONE_WOLF_PERCENT))
            .then_some(Archetype::LoneWolf { own, work })
    },
];

/// The scores of `figures`, each once it has enough to go on.
fn scores(figures: &Figures) -> Vec<Score> {
    let mut scores = Vec::new();
    if !figures.weeks.is_empty() {
        scores.push(Score::Consistency {
            weeks: figures.active_weeks(),
            of: figures.weeks.len() as u64,
        });
    }
    let commits = figures.commits();
    if commits >= MIN_COMMITS {
        let busiest = figures
            .repositories
            .iter()
            .map(|repository| repository.commits)
            .max()
            .unwrap_or(0);
        scores.push(Score::Exploration {
            others: commits - busiest,
            commits,
        });
    }
    let work = figures.work(|_| true);
    if work >= MIN_COMMITS {
        scores.push(Score::Collaboration {
            others: figures.work(|repository| !repository.own),
            work,
        });
    }
    scores
}

impl Archetype {
    /// Its place in Table 4-10, from 1, The Free Spirit last.
    pub(crate) fn number(&self) -> u64 {
        match self {
            Archetype::Architect { .. } => 1,
            Archetype::Shipmaster { .. } => 2,
            Archetype::Reviewer { .. } => 3,
            Archetype::OpenSourceHero { .. } => 4,
            Archetype::BugHunter { .. } => 5,
            Archetype::NightOwl { .. } => 6,
            Archetype::Polyglot { .. } => 7,
            Archetype::WeekendWarrior { .. } => 8,
            Archetype::Machine { .. } => 9,
            Archetype::Explorer { .. } => 10,
            Archetype::Guardian { .. } => 11,
            Archetype::LoneWolf { .. } => 12,
            Archetype::FreeSpirit => 13,
        }
    }

    /// Its kind, as the UI names it.
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            Archetype::Architect { .. } => "architect",
            Archetype::Shipmaster { .. } => "shipmaster",
            Archetype::Reviewer { .. } => "reviewer",
            Archetype::OpenSourceHero { .. } => "open-source-hero",
            Archetype::BugHunter { .. } => "bug-hunter",
            Archetype::NightOwl { .. } => "night-owl",
            Archetype::Polyglot { .. } => "polyglot",
            Archetype::WeekendWarrior { .. } => "weekend-warrior",
            Archetype::Machine { .. } => "machine",
            Archetype::Explorer { .. } => "explorer",
            Archetype::Guardian { .. } => "guardian",
            Archetype::LoneWolf { .. } => "lone-wolf",
            Archetype::FreeSpirit => "free-spirit",
        }
    }

    /// It as the UI is told it, and as a shared card keeps it: its kind, its number, and
    /// its figures, such as `{"kind": "night-owl", "number": 6, "night": 40, "pushes": 100}`.
    pub(crate) fn to_json(&self) -> Value {
        let mut json = match *self {
            Archetype::Architect { stars, commits } => json!({"stars": stars, "commits": commits}),
            Archetype::Shipmaster { releases, more } => json!({"releases": releases, "more": more}),
            Archetype::Reviewer { reviews, pulls } => json!({"reviews": reviews, "pulls": pulls}),
            Archetype::OpenSourceHero { others, work } => json!({"others": others, "work": work}),
            Archetype::BugHunter { issues, fixes } => json!({"issues": issues, "fixes": fixes}),
            Archetype::NightOwl { night, pushes } => json!({"night": night, "pushes": pushes}),
            Archetype::Polyglot { languages } => json!({"languages": languages}),
            Archetype::WeekendWarrior {
                weekend,
                contributions,
            } => json!({"weekend": weekend, "contributions": contributions}),
            Archetype::Machine { weeks, of } => json!({"weeks": weeks, "of": of}),
            Archetype::Explorer { repositories } => json!({"repositories": repositories}),
            Archetype::Guardian { years } => json!({"years": years}),
            Archetype::LoneWolf { own, work } => json!({"own": own, "work": work}),
            Archetype::FreeSpirit => json!({}),
        };
        json["kind"] = json!(self.kind());
        json["number"] = json!(self.number());
        json
    }

    /// The archetype that [`Archetype::to_json`] gave `json`, if it is one.
    pub(crate) fn from_json(json: &Value) -> Option<Archetype> {
        let number = |key: &str| json.get(key)?.as_u64();
        Some(match json.get("kind")?.as_str()? {
            "architect" => Archetype::Architect {
                stars: number("stars")?,
                commits: number("commits")?,
            },
            "shipmaster" => Archetype::Shipmaster {
                releases: number("releases")?,
                more: json.get("more")?.as_bool()?,
            },
            "reviewer" => Archetype::Reviewer {
                reviews: number("reviews")?,
                pulls: number("pulls")?,
            },
            "open-source-hero" => Archetype::OpenSourceHero {
                others: number("others")?,
                work: number("work")?,
            },
            "bug-hunter" => Archetype::BugHunter {
                issues: number("issues")?,
                fixes: number("fixes")?,
            },
            "night-owl" => Archetype::NightOwl {
                night: number("night")?,
                pushes: number("pushes")?,
            },
            "polyglot" => Archetype::Polyglot {
                languages: number("languages")?,
            },
            "weekend-warrior" => Archetype::WeekendWarrior {
                weekend: number("weekend")?,
                contributions: number("contributions")?,
            },
            "machine" => Archetype::Machine {
                weeks: number("weeks")?,
                of: number("of")?,
            },
            "explorer" => Archetype::Explorer {
                repositories: number("repositories")?,
            },
            "guardian" => Archetype::Guardian {
                years: number("years")?,
            },
            "lone-wolf" => Archetype::LoneWolf {
                own: number("own")?,
                work: number("work")?,
            },
            "free-spirit" => Archetype::FreeSpirit,
            _ => return None,
        })
    }
}

impl Score {
    /// The score, from 0 to 100, rounded half up.
    pub(crate) fn percent(&self) -> u64 {
        match *self {
            Score::Consistency { weeks, of } => percent(weeks, of),
            Score::Exploration { others, commits } => percent(others, commits),
            Score::Collaboration { others, work } => percent(others, work),
        }
    }

    pub(crate) fn kind(&self) -> &'static str {
        match self {
            Score::Consistency { .. } => "consistency",
            Score::Exploration { .. } => "exploration",
            Score::Collaboration { .. } => "collaboration",
        }
    }

    /// It as the UI is told it, with its percent, such as
    /// `{"kind": "consistency", "percent": 88, "weeks": 46, "of": 52}`.
    pub(crate) fn to_json(&self) -> Value {
        let mut json = match *self {
            Score::Consistency { weeks, of } => json!({"weeks": weeks, "of": of}),
            Score::Exploration { others, commits } => {
                json!({"others": others, "commits": commits})
            }
            Score::Collaboration { others, work } => json!({"others": others, "work": work}),
        };
        json["kind"] = json!(self.kind());
        json["percent"] = json!(self.percent());
        json
    }

    /// The score that [`Score::to_json`] gave `json`, if it is one. Its percent is told
    /// again from its figures.
    pub(crate) fn from_json(json: &Value) -> Option<Score> {
        let number = |key: &str| json.get(key)?.as_u64();
        Some(match json.get("kind")?.as_str()? {
            "consistency" => Score::Consistency {
                weeks: number("weeks")?,
                of: number("of")?,
            },
            "exploration" => Score::Exploration {
                others: number("others")?,
                commits: number("commits")?,
            },
            "collaboration" => Score::Collaboration {
                others: number("others")?,
                work: number("work")?,
            },
            _ => return None,
        })
    }
}

impl Dna {
    pub(crate) fn to_json(&self) -> Value {
        json!({
            "archetype": self.archetype.to_json(),
            "also": self.also.iter().map(Archetype::to_json).collect::<Vec<_>>(),
            "scores": self.scores.iter().map(Score::to_json).collect::<Vec<_>>(),
            "of": ARCHETYPES,
        })
    }

    /// The DNA that [`Dna::to_json`] gave `json`, if it is one.
    pub(crate) fn from_json(json: &Value) -> Option<Dna> {
        let list = |key: &str| json.get(key)?.as_array();
        Some(Dna {
            archetype: Archetype::from_json(json.get("archetype")?)?,
            also: list("also")?
                .iter()
                .map(Archetype::from_json)
                .collect::<Option<_>>()?,
            scores: list("scores")?
                .iter()
                .map(Score::from_json)
                .collect::<Option<_>>()?,
        })
    }
}

#[cfg(test)]
mod tests {
    use sea_orm::sea_query::prelude::chrono::{DateTime, Utc};

    use super::*;

    fn now() -> DateTimeUtc {
        "2026-12-09T12:00:00Z".parse::<DateTime<Utc>>().unwrap()
    }

    fn repository(name: &str, own: bool, commits: u64) -> Contributed {
        Contributed {
            name: name.to_owned(),
            own,
            public: true,
            language: None,
            commits,
            ..Contributed::default()
        }
    }

    /// Figures for which no rule holds, and every score is told.
    fn quiet() -> Figures {
        Figures {
            weeks: [vec![1; 30], vec![0; 22]].concat(),
            weekdays: [0, 6, 6, 6, 6, 6, 0],
            repositories: vec![
                repository("mona/one", true, 15),
                repository("other/two", false, 10),
            ],
            ..Figures::default()
        }
    }

    fn held(figures: &Figures) -> Vec<Archetype> {
        let dna = dna(figures, now());
        match dna.archetype {
            Archetype::FreeSpirit => Vec::new(),
            archetype => [vec![archetype], dna.also].concat(),
        }
    }

    #[test]
    fn with_no_rule_holding_they_are_a_free_spirit() {
        let dna = dna(&quiet(), now());
        assert_eq!(dna.archetype, Archetype::FreeSpirit);
        assert!(dna.also.is_empty());
        assert_eq!(dna.archetype.number(), ARCHETYPES);
        assert_eq!(
            dna.scores,
            [
                Score::Consistency { weeks: 30, of: 52 },
                Score::Exploration {
                    others: 10,
                    commits: 25
                },
                Score::Collaboration {
                    others: 10,
                    work: 25
                },
            ]
        );
        // 30 of 52 is 57.69…%, and half rounds up.
        assert_eq!(dna.scores[0].percent(), 58);
        assert_eq!(
            Score::Exploration {
                others: 1,
                commits: 8
            }
            .percent(),
            13
        );
    }

    #[test]
    fn scores_need_enough_to_go_on() {
        let figures = Figures {
            weeks: vec![0; 52],
            repositories: vec![repository("mona/one", true, 19)],
            ..Figures::default()
        };
        assert_eq!(
            dna(&figures, now()).scores,
            [Score::Consistency { weeks: 0, of: 52 }]
        );
        assert!(dna(&Figures::default(), now()).scores.is_empty());
    }

    #[test]
    fn the_architect_needs_stars_and_commits_of_their_own() {
        let mut figures = quiet();
        figures.stars = Some(500);
        figures.repositories[0].commits = 100;
        assert_eq!(
            held(&figures)[0],
            Archetype::Architect {
                stars: 500,
                commits: 100
            }
        );
        figures.stars = Some(499);
        assert!(!matches!(held(&figures)[0], Archetype::Architect { .. }));
        figures.stars = Some(10_000);
        figures.repositories[0].commits = 99;
        assert!(!matches!(
            held(&figures).first(),
            Some(Archetype::Architect { .. })
        ));
    }

    #[test]
    fn the_shipmaster_publishes_12_releases() {
        let mut figures = quiet();
        figures.releases = 12;
        figures.more_releases = true;
        assert_eq!(
            held(&figures),
            [Archetype::Shipmaster {
                releases: 12,
                more: true
            }]
        );
        figures.releases = 11;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_reviewer_reviews_more_than_they_open() {
        let mut figures = quiet();
        figures.repositories[1].reviews = 50;
        figures.repositories[1].pulls = 49;
        assert_eq!(
            held(&figures)[0],
            Archetype::Reviewer {
                reviews: 50,
                pulls: 49
            }
        );
        figures.repositories[1].pulls = 50;
        assert!(!matches!(held(&figures)[0], Archetype::Reviewer { .. }));
    }

    #[test]
    fn the_open_source_hero_works_on_others_public_repositories() {
        let mut figures = quiet();
        // 25 of 50 to others' public repositories.
        figures.repositories[0].commits = 25;
        figures.repositories[1].commits = 25;
        assert_eq!(
            held(&figures),
            [Archetype::OpenSourceHero {
                others: 25,
                work: 50
            }]
        );
        figures.repositories[1].public = false;
        assert!(held(&figures).is_empty());
        figures.repositories[1].public = true;
        figures.repositories[0].commits = 26;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_bug_hunter_opens_and_fixes_issues() {
        let mut figures = quiet();
        figures.repositories[1].issues = 20;
        figures.fixes = 5;
        assert_eq!(
            held(&figures),
            [Archetype::BugHunter {
                issues: 20,
                fixes: 5
            }]
        );
        figures.fixes = 4;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_night_owl_pushes_at_night() {
        let mut figures = quiet();
        let mut hours = [[0; 24]; 7];
        // 6 of 20 pushes at 23:00 or 3:00, and the rest at noon.
        hours[2][23] = 3;
        hours[3][3] = 3;
        hours[4][12] = 14;
        figures.hours = Some(hours);
        assert_eq!(
            held(&figures),
            [Archetype::NightOwl {
                night: 6,
                pushes: 20
            }]
        );
        // 06:00 is morning.
        hours[3][3] = 2;
        hours[3][6] = 1;
        figures.hours = Some(hours);
        assert!(held(&figures).is_empty());
        figures.hours = None;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_polyglot_commits_in_5_languages() {
        let mut figures = quiet();
        figures.repositories = ["Rust", "Go", "C", "Zig", "Lua", "Ada"]
            .iter()
            .enumerate()
            .map(|(at, language)| Contributed {
                name: format!("mona/{at}"),
                own: at % 2 == 0,
                public: true,
                language: Some((*language).to_owned()),
                // 5 of 100 commits each but the first and the last.
                commits: match at {
                    0 => 76,
                    5 => 4,
                    _ => 5,
                },
                ..Contributed::default()
            })
            .collect();
        assert_eq!(held(&figures), [Archetype::Polyglot { languages: 5 }]);
        figures.repositories[4].commits = 4;
        figures.repositories[0].commits = 77;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_weekend_warrior_contributes_on_weekends() {
        let mut figures = quiet();
        figures.weekdays = [10, 6, 6, 6, 6, 6, 10];
        assert_eq!(
            held(&figures),
            [Archetype::WeekendWarrior {
                weekend: 20,
                contributions: 50
            }]
        );
        figures.weekdays = [10, 6, 6, 6, 6, 7, 9];
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_machine_contributes_in_48_weeks() {
        let mut figures = quiet();
        figures.weeks = [vec![1; 48], vec![0; 4]].concat();
        assert_eq!(held(&figures), [Archetype::Machine { weeks: 48, of: 52 }]);
        figures.weeks[0] = 0;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_explorer_contributes_to_15_repositories() {
        let mut figures = quiet();
        figures.repositories = (0..15)
            .map(|at| Contributed {
                name: format!("other/{at}"),
                own: at < 8,
                public: true,
                issues: 1,
                ..Contributed::default()
            })
            .collect();
        assert_eq!(held(&figures), [Archetype::Explorer { repositories: 15 }]);
        figures.repositories.pop();
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_guardian_keeps_an_old_repository_going() {
        let mut figures = quiet();
        let at = |time: &str| time.parse::<DateTime<Utc>>().unwrap();
        figures.owned = vec![
            Owned {
                created_at: at("2019-01-01T00:00:00Z"),
                pushed_at: Some(at("2026-11-10T13:00:00Z")),
            },
            Owned {
                created_at: at("2014-01-01T00:00:00Z"),
                pushed_at: Some(at("2026-11-09T11:00:00Z")),
            },
            Owned {
                created_at: at("2025-01-01T00:00:00Z"),
                pushed_at: Some(at("2026-12-08T00:00:00Z")),
            },
        ];
        // The oldest is 12 years old, but was pushed to just over 30 days ago.
        assert_eq!(held(&figures), [Archetype::Guardian { years: 7 }]);
        figures.owned[0].pushed_at = None;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_lone_wolf_works_on_their_own() {
        let mut figures = quiet();
        figures.repositories[0].commits = 45;
        figures.repositories[1].commits = 5;
        assert_eq!(held(&figures), [Archetype::LoneWolf { own: 45, work: 50 }]);
        figures.repositories[1].commits = 6;
        assert!(held(&figures).is_empty());
    }

    #[test]
    fn the_rarest_comes_first_and_the_others_after() {
        let mut figures = quiet();
        figures.weeks = vec![3; 52];
        figures.releases = 40;
        figures.repositories[0].commits = 200;
        figures.stars = Some(800);
        let dna = dna(&figures, now());
        assert_eq!(
            dna.archetype,
            Archetype::Architect {
                stars: 800,
                commits: 200
            }
        );
        assert_eq!(
            dna.also,
            [
                Archetype::Shipmaster {
                    releases: 40,
                    more: false
                },
                Archetype::Machine { weeks: 52, of: 52 },
                Archetype::LoneWolf {
                    own: 200,
                    work: 210
                },
            ]
        );
    }

    #[test]
    fn a_dna_is_kept_as_json_and_read_back() {
        let mut figures = quiet();
        figures.weeks = vec![3; 52];
        figures.releases = 40;
        let told = dna(&figures, now());
        let json = told.to_json();
        assert_eq!(json["archetype"]["kind"], "shipmaster");
        assert_eq!(json["archetype"]["number"], 2);
        assert_eq!(json["also"][0]["kind"], "machine");
        assert_eq!(json["scores"][0]["percent"], 100);
        assert_eq!(json["of"], 13);
        assert_eq!(Dna::from_json(&json), Some(told));
        // Every archetype is read back as it was kept.
        for archetype in [
            Archetype::Architect {
                stars: 1,
                commits: 2,
            },
            Archetype::Shipmaster {
                releases: 1,
                more: true,
            },
            Archetype::Reviewer {
                reviews: 1,
                pulls: 2,
            },
            Archetype::OpenSourceHero { others: 1, work: 2 },
            Archetype::BugHunter {
                issues: 1,
                fixes: 2,
            },
            Archetype::NightOwl {
                night: 1,
                pushes: 2,
            },
            Archetype::Polyglot { languages: 1 },
            Archetype::WeekendWarrior {
                weekend: 1,
                contributions: 2,
            },
            Archetype::Machine { weeks: 1, of: 2 },
            Archetype::Explorer { repositories: 1 },
            Archetype::Guardian { years: 1 },
            Archetype::LoneWolf { own: 1, work: 2 },
            Archetype::FreeSpirit,
        ] {
            assert_eq!(
                Archetype::from_json(&archetype.to_json()),
                Some(archetype.clone())
            );
        }
        assert_eq!(Archetype::from_json(&json!({"kind": "wizard"})), None);
        assert_eq!(Archetype::from_json(&json!({"kind": "machine"})), None);
    }
}
