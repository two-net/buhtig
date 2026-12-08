//! The card of a Developer DNA (FR-DNA-07, FR-SHARE-22): the user's archetype, numbered as
//! one of a set of 13, with its emblem, the figure it comes from, the others that hold, and
//! their scores, for fun, in a frame of a collectible card's, to share. It comes 1200 by 630
//! pixels, or 750 by 1050 with `?layout=card`, a trading card's proportions, in one of
//! BuhTig's themes, as an SVG or a PNG, still.
//!
//! It names no repository and no account but the user's own, and says that it is for fun,
//! not an assessment of skill, and whether it counts private contributions.

use super::archetype::{Emblem, Told, listed, number};
use super::{counted, drawable, grouped};
use crate::dna::rules::{ARCHETYPES, Archetype, Dna, Score};
use crate::personality::percent;

// What the card says, kept apart from how it is drawn so that it can be translated
// (NFR-UX-07), in the words of the page (`src/app/dna/messages.ts`).

/// What the card is of, as its top right says.
pub(super) const DNA: &str = "Developer DNA";
/// That it is for fun, and no assessment of the developer (FR-DNA-01).
pub(super) const FOR_FUN: &str = "For fun, not an assessment of skill";
/// That it counts private contributions, which only a DNA with private work does.
pub(super) const PRIVATE: &str = "Includes private contributions";

/// Where its viewers may make their own, such as "Make your own: buhtig.example.com/-/me/dna".
pub(super) fn make_your_own(address: &str) -> String {
    format!("Make your own: {address}")
}

/// An archetype, by its name.
pub(super) fn name(archetype: &Archetype) -> &'static str {
    match archetype {
        Archetype::Architect { .. } => "The Architect",
        Archetype::Shipmaster { .. } => "The Shipmaster",
        Archetype::Reviewer { .. } => "The Reviewer",
        Archetype::OpenSourceHero { .. } => "The Open Source Hero",
        Archetype::BugHunter { .. } => "The Bug Hunter",
        Archetype::NightOwl { .. } => "The Night Owl",
        Archetype::Polyglot { .. } => "The Polyglot",
        Archetype::WeekendWarrior { .. } => "The Weekend Warrior",
        Archetype::Machine { .. } => "The Machine",
        Archetype::Explorer { .. } => "The Explorer",
        Archetype::Guardian { .. } => "The Guardian",
        Archetype::LoneWolf { .. } => "The Lone Wolf",
        Archetype::FreeSpirit => "The Free Spirit",
    }
}

/// The figure that an archetype comes from, in words, such as "Contributions in 50 of the
/// last 52 weeks".
pub(super) fn line(archetype: &Archetype) -> String {
    match *archetype {
        Archetype::Architect { stars, commits } => format!(
            "{} on a repository of their own, and {} to their own repositories",
            counted(stars, "star", "stars"),
            counted(commits, "commit", "commits")
        ),
        Archetype::Shipmaster { releases, more } => format!(
            "{}{} releases published in the last 52 weeks",
            grouped(releases),
            if more { "+" } else { "" }
        ),
        Archetype::Reviewer { reviews, pulls } => format!(
            "{} pull requests reviewed, and {} opened",
            grouped(reviews),
            grouped(pulls)
        ),
        Archetype::OpenSourceHero { others, work } => format!(
            "{}% of commits, pull requests and reviews in others' public repositories, {} of {}",
            percent(others, work),
            grouped(others),
            grouped(work)
        ),
        Archetype::BugHunter { issues, fixes } => format!(
            "{}, and {} that closed issues",
            counted(issues, "issue opened", "issues opened"),
            counted(fixes, "pull request", "pull requests")
        ),
        Archetype::NightOwl { night, pushes } => format!(
            "{}% of pushes in the last 90 days made from 22:00 to 06:00, local time",
            percent(night, pushes)
        ),
        Archetype::Polyglot { languages } => format!(
            "{} languages with 5% or more of commits each",
            grouped(languages)
        ),
        Archetype::WeekendWarrior {
            weekend,
            contributions,
        } => format!(
            "{}% of contributions in the last 52 weeks made on a Saturday or a Sunday",
            percent(weekend, contributions)
        ),
        Archetype::Machine { weeks, of } => format!(
            "Contributions in {} of the last {} weeks",
            grouped(weeks),
            grouped(of)
        ),
        Archetype::Explorer { repositories } => format!(
            "Contributions to {} in the last 52 weeks",
            counted(repositories, "repository", "repositories")
        ),
        Archetype::Guardian { years } => format!(
            "A repository of their own created {} ago, pushed to in the last 30 days",
            counted(years, "year", "years")
        ),
        Archetype::LoneWolf { own, work } => format!(
            "{}% of commits, pull requests and reviews in their own repositories, {} of {}",
            percent(own, work),
            grouped(own),
            grouped(work)
        ),
        Archetype::FreeSpirit => "No one figure stands out".to_owned(),
    }
}

/// What a score is of, such as "Consistency".
pub(super) fn score_label(score: &Score) -> &'static str {
    match score {
        Score::Consistency { .. } => "Consistency",
        Score::Exploration { .. } => "Exploration",
        Score::Collaboration { .. } => "Collaboration",
    }
}

/// The figure that a score comes from, in words, such as "46 of the last 52 weeks with
/// contributions".
pub(super) fn score_figure(score: &Score) -> String {
    match *score {
        Score::Consistency { weeks, of } => format!(
            "{} of the last {} weeks with contributions",
            grouped(weeks),
            grouped(of)
        ),
        Score::Exploration { others, commits } => format!(
            "{} of {} commits outside the busiest repository",
            grouped(others),
            grouped(commits)
        ),
        Score::Collaboration { others, work } => format!(
            "{} of {} commits, pull requests and reviews in others' repositories",
            grouped(others),
            grouped(work)
        ),
    }
}

/// Which emblem an archetype wears, as a personality's does.
fn emblem(archetype: &Archetype) -> Emblem {
    match archetype {
        Archetype::Architect { .. } => Emblem::Architect,
        Archetype::Shipmaster { .. } => Emblem::Anchor,
        Archetype::Reviewer { .. } => Emblem::Check,
        Archetype::OpenSourceHero { .. } => Emblem::Hero,
        Archetype::BugHunter { .. } => Emblem::Magnifier,
        Archetype::NightOwl { .. } => Emblem::Moon,
        Archetype::Polyglot { .. } => Emblem::Globe,
        Archetype::WeekendWarrior { .. } => Emblem::Sun,
        Archetype::Machine { .. } => Emblem::Gear,
        Archetype::Explorer { .. } => Emblem::Compass,
        Archetype::Guardian { .. } => Emblem::Shield,
        Archetype::LoneWolf { .. } => Emblem::Peak,
        Archetype::FreeSpirit => Emblem::Wind,
    }
}

/// The frame of a collectible card's that a DNA card is drawn in (Table 4-12), in its
/// theme's colors: a decoration around what it says, which changes none of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Frame {
    /// A double border.
    Classic,
    /// A border that shades from the theme's accent through its other colors, as foil.
    Holo,
    /// A thick square border, with a dashed one inside it.
    Retro,
    /// A drafting sheet's: a thin border, with ticks along it and marks at its corners.
    Blueprint,
}

impl Frame {
    pub const ALL: [Frame; 4] = [Frame::Classic, Frame::Holo, Frame::Retro, Frame::Blueprint];

    /// The frame that `name` names, such as `holo`.
    pub fn named(name: &str) -> Option<Frame> {
        Frame::ALL.into_iter().find(|frame| frame.name() == name)
    }

    pub fn name(self) -> &'static str {
        match self {
            Frame::Classic => "classic",
            Frame::Holo => "holo",
            Frame::Retro => "retro",
            Frame::Blueprint => "blueprint",
        }
    }
}

/// What a DNA card shows: its user's login, as GitHub spells it, their DNA, and whether it
/// counts private contributions, in its frame.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct DnaCard {
    pub login: String,
    pub dna: Dna,
    pub private: bool,
    pub frame: Frame,
}

impl DnaCard {
    pub(super) fn told(&self) -> Told {
        let Dna {
            archetype,
            also,
            scores,
        } = &self.dna;
        Told {
            name: name(archetype),
            number: number(archetype.number(), ARCHETYPES),
            for_fun: FOR_FUN,
            line: drawable(&line(archetype)),
            emblem: emblem(archetype),
            also: also.iter().map(name).collect(),
            scores: scores
                .iter()
                .map(|score| {
                    (
                        score_label(score),
                        score.percent(),
                        drawable(&score_figure(score)),
                    )
                })
                .collect(),
        }
    }
}

/// What a link preview says of the page of a shared card of `card`: its title, such as
/// "Developer DNA of mona", its description, and its image's alternative text.
pub(super) fn preview(card: &DnaCard) -> (String, String, String) {
    let told = card.told();
    let description = format!(
        "{}, {}. {}. {FOR_FUN}.",
        told.name,
        told.number,
        line(&card.dna.archetype)
    );
    (
        format!("Developer DNA of {}", card.login),
        description,
        alt(card),
    )
}

/// What the card of `card` shows, in words (FR-SHARE-05), as the page says it
/// (`src/app/dna/messages.ts`), such as "Developer DNA card of mona on GitHub, for fun, not an
/// assessment of skill: The Night Owl, No. 6 of 13. 40% of pushes … . Also The Machine.
/// Consistency 88%, 46 of the last 52 weeks with contributions."
pub(super) fn alt(card: &DnaCard) -> String {
    let told = card.told();
    let mut alt = format!(
        "Developer DNA card of {} on GitHub, for fun, not an assessment of skill: {}, {}. {}.",
        card.login,
        told.name,
        told.number,
        line(&card.dna.archetype)
    );
    if !told.also.is_empty() {
        alt.push_str(&format!(" Also {}.", listed(&told.also)));
    }
    for score in &card.dna.scores {
        alt.push_str(&format!(
            " {} {}%, {}.",
            score_label(score),
            score.percent(),
            score_figure(score)
        ));
    }
    if card.private {
        alt.push_str(&format!(" {PRIVATE}."));
    }
    alt
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn archetypes_are_told_with_their_figures() {
        assert_eq!(
            line(&Archetype::Architect {
                stars: 1_204,
                commits: 1
            }),
            "1,204 stars on a repository of their own, and 1 commit to their own repositories"
        );
        assert_eq!(
            line(&Archetype::Shipmaster {
                releases: 50,
                more: true
            }),
            "50+ releases published in the last 52 weeks"
        );
        assert_eq!(
            line(&Archetype::NightOwl {
                night: 1,
                pushes: 8
            }),
            "13% of pushes in the last 90 days made from 22:00 to 06:00, local time"
        );
        assert_eq!(
            line(&Archetype::BugHunter {
                issues: 24,
                fixes: 1
            }),
            "24 issues opened, and 1 pull request that closed issues"
        );
        assert_eq!(
            line(&Archetype::Guardian { years: 7 }),
            "A repository of their own created 7 years ago, pushed to in the last 30 days"
        );
        assert_eq!(
            score_figure(&Score::Collaboration {
                others: 1_000,
                work: 1_200
            }),
            "1,000 of 1,200 commits, pull requests and reviews in others' repositories"
        );
    }

    #[test]
    fn frames_are_named() {
        for frame in Frame::ALL {
            assert_eq!(Frame::named(frame.name()), Some(frame));
        }
        assert_eq!(Frame::named("Holo"), None);
        assert_eq!(Frame::named(""), None);
    }

    #[test]
    fn the_alt_text_says_all_the_card_shows() {
        let card = DnaCard {
            login: "mona".to_owned(),
            dna: Dna {
                archetype: Archetype::Machine { weeks: 50, of: 52 },
                also: vec![
                    Archetype::Explorer { repositories: 20 },
                    Archetype::LoneWolf { own: 9, work: 10 },
                ],
                scores: vec![Score::Consistency { weeks: 50, of: 52 }],
            },
            private: true,
            frame: Frame::Holo,
        };
        assert_eq!(
            alt(&card),
            "Developer DNA card of mona on GitHub, for fun, not an assessment of skill: The \
             Machine, No. 9 of 13. Contributions in 50 of the last 52 weeks. Also The Explorer \
             and The Lone Wolf. Consistency 96%, 50 of the last 52 weeks with contributions. \
             Includes private contributions."
        );
        let told = card.told();
        assert_eq!(told.emblem, Emblem::Gear);
        assert_eq!(told.for_fun, FOR_FUN);
        assert_eq!(
            told.scores,
            [(
                "Consistency",
                96,
                Some("50 of the last 52 weeks with contributions".to_owned())
            )]
        );
    }
}
