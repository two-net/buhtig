//! What a profile card shows (FR-SHARE-23), laid out as a dashboard's card is: BuhTig's mark
//! and wordmark, "Profile", the user's login, their 52 weeks, five figures each beside its
//! icon and said in words (NFR-UX-05), their contributions per week as a line, and where the
//! profile is published, with when it is as of.

use std::borrow::Cow;

use super::{Below, Content, Figure, Title, icons};
use crate::card::profile::{
    CONTRIBUTIONS, LONGEST_STREAK, NO_CONTRIBUTIONS, PROFILE, PULLS, ProfileCard, REVIEWS, STAMPS,
    per_week, period, weeks,
};

/// What the card of `card` shows. It always shows all five figures, which fit beside one
/// another, a streak of none as "None".
pub(super) fn content(card: &ProfileCard) -> Content<'_> {
    let contributions = card.contributions();
    let longest = match card.longest {
        Some(longest) => weeks(longest),
        None => crate::card::NONE.to_owned(),
    };
    let figures = vec![
        Figure::number(icons::PULSE, contributions, CONTRIBUTIONS),
        Figure::text(icons::CALENDAR, &longest, vec![LONGEST_STREAK.to_owned()]),
        Figure::number(icons::PULL, card.pulls, PULLS),
        Figure::number(icons::EYE, card.reviews, REVIEWS),
        Figure {
            labels: STAMPS.iter().map(|label| (*label).to_owned()).collect(),
            ..Figure::number(icons::LOCATION, card.stamps, STAMPS[0])
        },
    ];
    let label = match contributions {
        0 => NO_CONTRIBUTIONS.to_owned(),
        contributions => per_week(contributions),
    };
    Content {
        kind: PROFILE,
        title: Title::MutedFirst("@".to_owned(), &card.login),
        description: Some(Cow::Owned(period(&card.from, &card.to))),
        figures,
        below: Some(Below::Chart(label, &card.weeks)),
    }
}

#[cfg(test)]
mod tests {
    use crate::card::profile::tests::mona;
    use crate::card::render;
    use crate::card::theme;
    use crate::card::{Card, Layout, Subject};

    use super::super::source;

    fn card(profile: crate::card::ProfileCard) -> Card {
        Card {
            subject: Subject::Profile(Box::new(profile)),
            address: "buhtig.example.com/-/u/mona".to_owned(),
            day: "9 Dec 2026".to_owned(),
        }
    }

    #[test]
    fn profile_cards_come_in_every_theme() {
        for (_, palette) in theme::all() {
            let drawing = source(&card(mona()), *palette, Layout::Large, false);
            assert!(drawing.style.is_none());
            for text in [
                "Profile",
                "mona",
                "14 Dec 2025 – 9 Dec 2026, the last 52 weeks",
                "361",
                "52 weeks",
                "Longest streak",
                "Pull requests",
                "Reviews",
                "buhtig.example.com/-/u/mona",
                "As of 9 Dec 2026",
            ] {
                assert!(drawing.source.contains(text), "{text}");
            }
            render::svg(&drawing.source, "alt", None).unwrap();
        }
        let png = render::png(&source(&card(mona()), theme::light(), Layout::Large, false).source)
            .unwrap();
        assert!(!png.is_empty());
    }

    #[test]
    fn a_quiet_year_says_so() {
        let quiet = crate::card::ProfileCard {
            weeks: vec![0; 52],
            active_weeks: 0,
            longest: None,
            ..mona()
        };
        let drawing = source(&card(quiet), theme::light(), Layout::Large, false);
        assert!(
            drawing
                .source
                .contains("No contributions in the last 52 weeks")
        );
        assert!(drawing.source.contains("None"));
    }

    #[test]
    fn a_login_is_escaped() {
        let odd = crate::card::ProfileCard {
            login: "<mona&>".to_owned(),
            ..mona()
        };
        let drawing = source(&card(odd), theme::light(), Layout::Large, false);
        assert!(drawing.source.contains("&lt;mona&amp;&gt;"));
        assert!(!drawing.source.contains("<mona"));
    }
}
