//! What the images that other sites show, summary cards and badges, read of GitHub
//! (FR-SHARE-03, FR-SHARE-08). They show what the shared cache holds (FR-DATA-04), so only
//! public data, and only of a resource opened on this BuhTig: one that the shared cache
//! holds, however old. Arbitrary names cost GitHub nothing. A README shows them whether or
//! not anyone opens the dashboard, so they keep what they show fresh. When a resource under
//! a dashboard is older than `cache.ttl`, they ask GitHub again, as a visitor does, with
//! BuhTig's application credential ([`Viewer::Embed`]):
//!
//! - at most once per resource per `cache.ttl`, however often they are shown and whichever
//!   of them asks, a card or a badge, and in one fetch for all the requests that want it at
//!   once (FR-DATA-08);
//! - held back by the reserve that visitors keep (FR-DATA-11), but by no visitor's own limit
//!   (FR-DATA-10), since an image proxy, as GitHub's for READMEs, makes all of an image's
//!   readers one visitor.
//!
//! When they cannot, or GitHub fails, they show what they last had (FR-DATA-05), with when
//! GitHub gave it.
//!
//! With `sharing.embeds` off (FR-SHARE-10), they show only what the shared cache holds fresh,
//! and never ask GitHub, as link previews do (FR-NAV-06).

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use sea_orm::entity::prelude::DateTimeUtc;
use serde_json::Value;
use tracing::error;

use crate::cache::{self, Cache, Cached, Outcome, Viewer};
use crate::github::{List, Path};

/// A resource under a dashboard that a card or a badge reads, which each asks GitHub for at
/// most once per `cache.ttl`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Resource {
    Repository,
    /// A repository's open pull requests, as a search counts them.
    Pulls,
    /// A repository's latest release.
    Release,
    /// A repository's commit activity over the last 52 weeks.
    Activity,
    Organization,
    /// An organization's repositories, as its dashboard reads them (FR-ORG-08).
    Repositories,
}

/// What was read of a resource: its data, when GitHub gave or confirmed it, and whether
/// that was within `cache.ttl`.
#[derive(Debug)]
pub(crate) struct Read<T> {
    pub(crate) data: T,
    pub(crate) fetched_at: DateTimeUtc,
    pub(crate) fresh: bool,
}

impl<T> Read<T> {
    fn of(cached: Cached<T>, fresh: bool) -> Read<T> {
        Read {
            data: cached.data,
            fetched_at: cached.fetched_at,
            fresh,
        }
    }
}

pub struct Refresher {
    cache: Arc<Cache>,
    /// How long data counts as fresh: `cache.ttl`, and so how often each resource may be
    /// asked for.
    ttl: Duration,
    /// Whether what is not fresh is asked for again, as `sharing.embeds` says.
    refresh: bool,
    /// When a resource was last asked for, by its lowercased dashboard, held only while
    /// that limits it. In memory alone (NFR-REL-02).
    asked: Mutex<HashMap<(String, Resource), Instant>>,
}

impl Refresher {
    /// What cards and badges read from `cache`, asking GitHub for what is older than `ttl`
    /// at most once per `ttl`, if they `refresh`.
    pub fn new(cache: Arc<Cache>, ttl: Duration, refresh: bool) -> Refresher {
        Refresher {
            cache,
            ttl,
            refresh,
            asked: Mutex::default(),
        }
    }

    pub(crate) fn cache(&self) -> &Arc<Cache> {
        &self.cache
    }

    /// How long data counts as fresh.
    pub(crate) fn ttl(&self) -> Duration {
        self.ttl
    }

    /// What the shared cache holds of the resource at `path`, which an image is of: however
    /// old, if it may be refreshed, or else only while it is fresh. Nothing else may be
    /// asked of GitHub for an image unless this is held, so that one of a resource not
    /// opened on this BuhTig costs it nothing.
    pub(crate) async fn held(&self, dashboard: &str, path: &Path) -> Option<Value> {
        let held = match self.refresh {
            true => self.cache.stored_shared(path).await,
            false => self.cache.fresh_shared(dashboard, path).await,
        };
        logged(held).map(|held| held.data)
    }

    /// The resource at `path` that an image is of, such as a repository, read as
    /// [`Refresher::one`] reads one, if it is [`Refresher::held`].
    pub(crate) async fn subject(
        &self,
        dashboard: &str,
        resource: Resource,
        path: &Path,
    ) -> Option<Read<Value>> {
        self.held(dashboard, path).await?;
        self.one(dashboard, resource, path).await
    }

    /// The resource at `path`: fresh from the cache, else from GitHub, unless an image asked
    /// for it within `cache.ttl`, else however old the cache holds it. Only what is fresh,
    /// if it may not be refreshed.
    pub(crate) async fn one(
        &self,
        dashboard: &str,
        resource: Resource,
        path: &Path,
    ) -> Option<Read<Value>> {
        let cache = &self.cache;
        self.read(
            dashboard,
            resource,
            cache.fresh_shared(dashboard, path),
            || cache.get(&Viewer::Embed, dashboard, path),
            || cache.stored_shared(path),
        )
        .await
    }

    /// A resource that may not exist, such as a latest release, as [`Refresher::one`] reads
    /// one: `None` in its data if GitHub found nothing there.
    pub(crate) async fn optional(
        &self,
        dashboard: &str,
        resource: Resource,
        path: &Path,
    ) -> Option<Read<Option<Value>>> {
        let cache = &self.cache;
        self.read(
            dashboard,
            resource,
            cache.fresh_shared_optional(dashboard, path),
            || cache.get_optional(&Viewer::Embed, dashboard, path),
            || cache.stored_shared_optional(path),
        )
        .await
    }

    /// A list, of at most `limit` items with only their `fields`, as [`Refresher::one`]
    /// reads one, and as [`Cache::get_list_of`] stores it.
    pub(crate) async fn list_of(
        &self,
        dashboard: &str,
        resource: Resource,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Option<Read<List>> {
        let cache = &self.cache;
        self.read(
            dashboard,
            resource,
            cache.fresh_shared_list_of(dashboard, path, limit, fields),
            || cache.get_list_of(&Viewer::Embed, dashboard, path, limit, fields),
            || cache.stored_shared_list_of(path, limit, fields),
        )
        .await
    }

    /// What is `fresh`, else what `get` asks GitHub for, if it may, else what is `stored`.
    async fn read<T, Get, Getting, Stored, Storing>(
        &self,
        dashboard: &str,
        resource: Resource,
        fresh: impl Future<Output = Result<Option<Cached<T>>, cache::Error>>,
        get: Get,
        stored: Stored,
    ) -> Option<Read<T>>
    where
        Get: FnOnce() -> Getting,
        Getting: Future<Output = Result<Outcome<T>, cache::Error>>,
        Stored: FnOnce() -> Storing,
        Storing: Future<Output = Result<Option<Cached<T>>, cache::Error>>,
    {
        if let Some(fresh) = logged(fresh.await) {
            return Some(Read::of(fresh, true));
        }
        if !self.refresh {
            return None;
        }
        if self.may_ask(dashboard, resource) {
            match get().await {
                Ok(Outcome::Data(cached)) => {
                    let fresh = cached.stale.is_none();
                    return Some(Read::of(cached, fresh));
                }
                // GitHub is still computing it, or the reserve holds the image back and
                // nothing is stored, or GitHub has none, as for a repository gone since.
                Ok(Outcome::Computing) | Err(_) => {}
            }
        }
        logged(stored().await).map(|stored| Read::of(stored, false))
    }

    /// Whether an image may ask GitHub for `resource` of `dashboard` now: unless one did
    /// within `cache.ttl`, whatever it got. If it may, it is then asking.
    fn may_ask(&self, dashboard: &str, resource: Resource) -> bool {
        let now = Instant::now();
        let key = (dashboard.to_ascii_lowercase(), resource);
        let mut asked = self.asked();
        if asked
            .get(&key)
            .is_some_and(|at| now.duration_since(*at) < self.ttl)
        {
            return false;
        }
        if !asked.contains_key(&key) {
            // Adding a resource first drops those that no longer limit anything, so that
            // only current ones stay in memory.
            asked.retain(|_, at| now.duration_since(*at) < self.ttl);
        }
        asked.insert(key, now);
        true
    }

    /// The times asked, even if a thread panicked while it held them: every change to
    /// them leaves them consistent.
    fn asked(&self) -> MutexGuard<'_, HashMap<(String, Resource), Instant>> {
        self.asked.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// What the cache read, with a database error logged as nothing.
fn logged<T>(read: Result<Option<T>, cache::Error>) -> Option<T> {
    read.unwrap_or_else(|error| {
        error!("cannot read what an image shows: {error}");
        None
    })
}

#[cfg(test)]
mod tests {
    use sea_orm::DatabaseConnection;

    use super::*;
    use crate::config::{CacheConfig, LimitsConfig};
    use crate::github::stub::{Stub, answer, client};

    #[test]
    fn each_resource_is_asked_for_once_per_ttl() {
        let stub = Stub::new(|_| answer(404, &[], "{}"));
        let cache = Cache::new(
            DatabaseConnection::default(),
            Arc::new(client(&stub)),
            &CacheConfig {
                ttl: Duration::ZERO,
                retention: Duration::ZERO,
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: 30,
            },
        );
        let refresher = Refresher::new(Arc::new(cache), Duration::from_secs(60 * 60), true);
        assert!(refresher.may_ask("/Acme/Widget", Resource::Repository));
        // Whatever case the dashboard's path is in.
        assert!(!refresher.may_ask("/acme/widget", Resource::Repository));
        assert!(refresher.may_ask("/acme/widget", Resource::Pulls));
        assert!(refresher.may_ask("/acme/gadget", Resource::Repository));
        assert_eq!(refresher.asked().len(), 3);

        // Once `cache.ttl` has passed, a resource may be asked for again, and those that
        // limit nothing any longer go as others come.
        let refresher = Refresher {
            ttl: Duration::ZERO,
            ..refresher
        };
        assert!(refresher.may_ask("/acme/widget", Resource::Repository));
        assert!(refresher.may_ask("/acme/widget", Resource::Repository));
        assert_eq!(refresher.asked().len(), 3);
        assert!(refresher.may_ask("/acme/widget", Resource::Release));
        assert_eq!(refresher.asked().len(), 1);
    }
}
