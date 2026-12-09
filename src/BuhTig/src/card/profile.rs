//! The card of a profile (FR-SHARE-23): a user's last 52 weeks on GitHub, as their profile
//! tells them (§4.25), in figures and a line of their contributions per week, 1200 by 630
//! pixels, in one of BuhTig's themes, as an SVG or a PNG, still. It is drawn of the profile
//! that its user published, or for them alone, of their own, before they do.
//!
//! It names no repository and no account but the user's own, and only ever tells of their
//! public activity, which is all that a published profile keeps.

use serde_json::Value;

use super::{counted, day_of, grouped};

// What the card says, kept apart from how it is drawn so that it can be translated
// (NFR-UX-07), in the words of the page (`src/app/profile/messages.ts`).

/// What the card is of, as its top right says.
pub(super) const PROFILE: &str = "Profile";
pub(super) const CONTRIBUTIONS: &str = "Contributions";
pub(super) const LONGEST_STREAK: &str = "Longest streak";
pub(super) const PULLS: &str = "Pull requests";
pub(super) const REVIEWS: &str = "Reviews";
/// What its stamps are, the first that fits.
pub(super) const STAMPS: [&str; 2] = ["Public repositories contributed to", "Repositories"];
pub(super) const NO_CONTRIBUTIONS: &str = "No contributions in the last 52 weeks";

/// The period, such as "14 Dec 2025 – 9 Dec 2026, the last 52 weeks".
pub(super) fn period(from: &str, to: &str) -> String {
    format!("{from} – {to}, the last 52 weeks")
}

/// A streak of `weeks` weeks, such as "12 weeks".
pub(super) fn weeks(weeks: u64) -> String {
    counted(weeks, "week", "weeks")
}

/// What its chart is, such as "1,234 contributions per week, last 52 weeks", in all.
pub(super) fn per_week(contributions: u64) -> String {
    format!(
        "{} in the last 52 weeks, per week",
        counted(contributions, "contribution", "contributions")
    )
}

/// What a profile card shows: its user's login, as GitHub spells it, the first and last days
/// of their 52 weeks, as a card writes days, such as "14 Dec 2025", and their figures.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ProfileCard {
    pub login: String,
    pub from: String,
    pub to: String,
    /// Their contributions in each of the 52 weeks, oldest first.
    pub weeks: Vec<u64>,
    /// How many of the weeks had contributions.
    pub active_weeks: u64,
    /// Their longest run of weeks in a row with contributions, if they had any.
    pub longest: Option<u64>,
    pub pulls: u64,
    pub reviews: u64,
    /// The stamps of their passport: the public repositories they contributed to.
    pub stamps: u64,
}

impl ProfileCard {
    /// The card of `year`, as a profile tells it (`crate::profile`): `None` if it is not one.
    pub fn of(year: &Value) -> Option<ProfileCard> {
        let count = |pointer: &str| year.pointer(pointer).and_then(Value::as_u64);
        Some(ProfileCard {
            login: year.get("login")?.as_str()?.to_owned(),
            from: day_of(year.get("from")?.as_str()?)?,
            to: day_of(year.get("to")?.as_str()?)?,
            weeks: year
                .get("weeks")?
                .as_array()?
                .iter()
                .map(Value::as_u64)
                .collect::<Option<_>>()?,
            active_weeks: count("/totals/weeks")?,
            longest: count("/longest_run/weeks"),
            pulls: count("/totals/pulls")?,
            reviews: count("/totals/reviews")?,
            stamps: year.get("stamps")?.as_array()?.len() as u64,
        })
    }

    pub(super) fn contributions(&self) -> u64 {
        self.weeks.iter().sum()
    }
}

/// What a link preview says of the page of `card`'s published profile: its title, such as
/// "mona's year on GitHub", its description, and its image's alternative text.
pub(super) fn preview(card: &ProfileCard) -> (String, String, String) {
    let mut description = format!(
        "{} in {} of the last 52 weeks, to {}.",
        counted(card.contributions(), "contribution", "contributions"),
        grouped(card.active_weeks),
        counted(card.stamps, "public repository", "public repositories"),
    );
    if let Some(longest) = card.longest {
        description.push_str(&format!(" Longest streak: {}.", weeks(longest)));
    }
    (
        format!("{}'s year on GitHub", card.login),
        description,
        alt(card),
    )
}

/// What the card of `card` shows, in words (FR-SHARE-05), as the page says it
/// (`src/app/profile/messages.ts`), such as "Profile card of mona on GitHub, 14 Dec 2025 –
/// 9 Dec 2026, the last 52 weeks: 361 contributions, in 52 of the weeks. Longest streak: 52
/// weeks. 4 pull requests. 6 reviews. 4 public repositories contributed to."
pub(super) fn alt(card: &ProfileCard) -> String {
    let mut alt = format!(
        "Profile card of {} on GitHub, {}: {}, in {} of the weeks.",
        card.login,
        period(&card.from, &card.to),
        counted(card.contributions(), "contribution", "contributions"),
        grouped(card.active_weeks),
    );
    if let Some(longest) = card.longest {
        alt.push_str(&format!(" {LONGEST_STREAK}: {}.", weeks(longest)));
    }
    alt.push_str(&format!(
        " {}. {}. {}.",
        counted(card.pulls, "pull request", "pull requests"),
        counted(card.reviews, "review", "reviews"),
        counted(
            card.stamps,
            "public repository contributed to",
            "public repositories contributed to"
        ),
    ));
    alt
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn mona() -> ProfileCard {
        ProfileCard {
            login: "mona".to_owned(),
            from: "14 Dec 2025".to_owned(),
            to: "9 Dec 2026".to_owned(),
            weeks: [vec![7; 51], vec![4]].concat(),
            active_weeks: 52,
            longest: Some(52),
            pulls: 4,
            reviews: 6,
            stamps: 4,
        }
    }

    #[test]
    fn a_profile_card_says_what_it_shows() {
        assert_eq!(
            alt(&mona()),
            "Profile card of mona on GitHub, 14 Dec 2025 – 9 Dec 2026, the last 52 weeks: \
             361 contributions, in 52 of the weeks. Longest streak: 52 weeks. 4 pull requests. \
             6 reviews. 4 public repositories contributed to."
        );
        let (title, description, _) = preview(&mona());
        assert_eq!(title, "mona's year on GitHub");
        assert_eq!(
            description,
            "361 contributions in 52 of the last 52 weeks, to 4 public repositories. Longest \
             streak: 52 weeks."
        );
        let quiet = ProfileCard {
            weeks: vec![0; 52],
            active_weeks: 0,
            longest: None,
            pulls: 1,
            reviews: 1,
            stamps: 1,
            ..mona()
        };
        assert_eq!(
            alt(&quiet),
            "Profile card of mona on GitHub, 14 Dec 2025 – 9 Dec 2026, the last 52 weeks: 0 \
             contributions, in 0 of the weeks. 1 pull request. 1 review. 1 public repository \
             contributed to."
        );
        assert_eq!(per_week(1), "1 contribution in the last 52 weeks, per week");
    }

    #[test]
    fn a_card_is_of_what_a_profile_tells() {
        let weeks = [[7; 51].as_slice(), &[4]].concat();
        let year = serde_json::json!({
            "login": "mona",
            "from": "2025-12-14T00:00:00.000Z",
            "to": "2026-12-09T12:00:00.000Z",
            "weeks": weeks,
            "longest_run": {"weeks": 52, "from": "2025-12-14", "to": "2026-12-06"},
            "totals": {"weeks": 52, "pulls": 4, "reviews": 6},
            "stamps": [{}, {}, {}, {}],
        });
        assert_eq!(ProfileCard::of(&year), Some(mona()));
        let mut quiet = year.clone();
        quiet["longest_run"] = Value::Null;
        assert_eq!(ProfileCard::of(&quiet).unwrap().longest, None);
        let mut wrong = year;
        wrong["weeks"] = serde_json::json!(["7"]);
        assert_eq!(ProfileCard::of(&wrong), None);
    }
}
