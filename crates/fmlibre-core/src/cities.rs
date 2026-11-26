//! The game's cities: every city of its database, which a player's city of birth points at (see `youth_intake.rs`).
//!
//! The game keeps its cities as `db::CITY` objects in a pool of its own (see `object_pool.rs`): 88-byte slots in FM27,
//! 58,475 of them, all used. Nothing the editor reads points at all of them, so they are found by their class (see
//! `rtti.rs`) and read from that pool: its slots read once, a few megabytes, and the name of each city from the string
//! it points at. The list is kept for the session, as a city does not change while the game runs, and is read again only
//! once the game has loaded another save. Only reads memory.

use std::fmt;
use std::sync::Arc;

use serde::Serialize;

use crate::coded::Coded;
use crate::object_pool::ObjectPool;
use crate::players::nation_uid;
use crate::rtti;
use crate::session::Session;
use crate::text::{fold, read_fm_string};
use crate::youth_intake::City;

/// The class of the game's city objects, as RTTI names it.
const CITY_CLASS: &str = "db::CITY";

/// The size of a city object, in bytes: a pool of smaller slots holds no city.
const CITY_SLOT: u64 = 88;

/// How many slots of a pool are looked at to tell the pool that holds the cities from the game's other pools.
const CITY_PEEK: u64 = 64;

/// The most cities one search answers with, however many it is asked for.
const MOST_CITIES: usize = 200;

/// The cities of the game's database that match a search: what a city of birth is picked from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CityPage {
    /// The cities whose name holds every word of the search, by name: at most the number asked for.
    pub cities: Vec<City>,
    /// Whether more cities match than the page holds.
    pub more: bool,
}

/// The game's cities, by name, each name folded once for a search to match against: a search would fold all 58,475 of
/// them at every key otherwise.
pub(crate) struct Cities {
    list: Vec<City>,
    folded: Vec<String>,
}

/// The cities read before, and how many saves the game had loaded when they were read (see `standings.rs`): none when
/// the game has loaded another save since, as the cities of that one are to be read.
pub(crate) type CityCache = Option<(Option<u64>, Arc<Cities>)>;

/// Why the game's cities cannot be read.
#[derive(Debug)]
pub enum CitiesError {
    /// The layout does not place the cities' fields.
    NotInLayout,
    /// The game names no class of a city: another build may call it otherwise.
    NoClass,
    /// None of the game's pools of objects holds its cities.
    NoPool,
}

impl fmt::Display for CitiesError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CitiesError::NotInLayout => f.write_str("the layout does not place the cities"),
            CitiesError::NoClass => {
                f.write_str("the game names no class of a city: another build may call it otherwise")
            }
            CitiesError::NoPool => f.write_str("none of the game's pools of objects holds its cities"),
        }
    }
}

impl std::error::Error for CitiesError {}

impl Coded for CitiesError {
    fn code(&self) -> &'static str {
        match self {
            CitiesError::NotInLayout => "cities.notInLayout",
            CitiesError::NoClass => "cities.noClass",
            CitiesError::NoPool => "cities.noPool",
        }
    }
}

impl Session {
    /// The cities of the game's database whose name holds every word of `query`, accents and case ignored, by name: at
    /// most `limit` of them, and whether more match. Only reads memory, and only the first time it is asked for.
    pub fn search_cities(&self, query: &str, limit: usize) -> Result<CityPage, CitiesError> {
        let cities = self.cities()?;
        let folded = fold(query);
        let words: Vec<&str> = folded.split_whitespace().collect();
        let limit = limit.clamp(1, MOST_CITIES);
        let mut found = Vec::new();
        let mut more = false;
        for (city, name) in cities.list.iter().zip(cities.folded.iter()) {
            if !holds(name, &words) {
                continue;
            }
            if found.len() == limit {
                more = true;
                break;
            }
            found.push(city.clone());
        }
        Ok(CityPage { cities: found, more })
    }

    /// Every city of the game's database, by name: read the first time one is asked for, and kept until the game has
    /// loaded another save.
    fn cities(&self) -> Result<Arc<Cities>, CitiesError> {
        let loads = self.loads();
        if let Some(cities) = self.cached_cities(loads) {
            return Ok(cities);
        }
        // One read at a time: a search made while another is reading waits for that pass rather than read again.
        let _scanning = self.cities_scan.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(cities) = self.cached_cities(loads) {
            return Ok(cities);
        }
        let found = Arc::new(self.scan_cities()?);
        *self.cities.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((loads, Arc::clone(&found)));
        Ok(found)
    }

    /// The cities read before, those that were read with `loads` saves loaded: none when the game has loaded another
    /// save since, as the cities of that one are to be read.
    fn cached_cities(&self, loads: Option<u64>) -> Option<Arc<Cities>> {
        let cached = self.cities.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        cached.filter(|(then, _)| *then == loads).map(|(_, cities)| cities)
    }

    /// Every city of the game's database, by name: the slots of their pool read once, and the name of each city from
    /// the string it points at.
    fn scan_cities(&self) -> Result<Cities, CitiesError> {
        let layout = self.layout.city.as_ref().ok_or(CitiesError::NotInLayout)?;
        let vtables = rtti::vtables(&self.process, &self.plugin, CITY_CLASS);
        if vtables.is_empty() {
            return Err(CitiesError::NoClass);
        }
        let pool = self.city_pool(&vtables).ok_or(CitiesError::NoPool)?;
        let size = pool.slot_size as usize;
        let mut read: Vec<(City, String)> = Vec::new();
        for (index, &chunk) in pool.chunks.iter().enumerate() {
            let Ok(bytes) = self.process.read_bytes(chunk, pool.slots_of(index) as usize * size) else {
                continue;
            };
            for (slot, bytes) in bytes.chunks_exact(size).enumerate() {
                if !u64_in(bytes, 0).is_some_and(|vtable| vtables.contains(&vtable)) {
                    continue;
                }
                let Some(uid) = u32_in(bytes, layout.uid) else {
                    continue;
                };
                let Some(name) = u64_in(bytes, layout.name).and_then(|at| read_fm_string(&self.process, at)) else {
                    continue;
                };
                if name.is_empty() {
                    continue;
                }
                let nation = u64_in(bytes, layout.nation).unwrap_or(0);
                let address = chunk + (slot * size) as u64;
                let folded = fold(&name);
                let nation_uid = nation_uid(&self.process, &self.layout, nation);
                read.push((City { address, uid: Some(uid), name, nation_uid }, folded));
            }
        }
        if read.is_empty() {
            return Err(CitiesError::NoPool);
        }
        // By name, as the select offers them; the id tells cities of one name apart.
        read.sort_by(|(a, a_name), (b, b_name)| {
            a_name.cmp(b_name).then_with(|| a.uid.cmp(&b.uid)).then_with(|| a.address.cmp(&b.address))
        });
        let (list, folded) = read.into_iter().unzip();
        Ok(Cities { list, folded })
    }

    /// The pool that holds the game's cities: one of slots large enough for a city, whose first slots are cities, as
    /// the game's other pools hold other objects.
    fn city_pool(&self, vtables: &[u64]) -> Option<ObjectPool> {
        self.object_pools().into_iter().find(|pool| {
            let size = u64::from(pool.slot_size);
            if size < CITY_SLOT {
                return false;
            }
            let Some(&chunk) = pool.chunks.first() else {
                return false;
            };
            let slots = pool.slots_of(0).min(CITY_PEEK);
            let Ok(bytes) = self.process.read_bytes(chunk, (slots * size) as usize) else {
                return false;
            };
            bytes.chunks_exact(size as usize).any(|slot| u64_in(slot, 0).is_some_and(|word| vtables.contains(&word)))
        })
    }
}

/// Whether a city's name, folded, holds every word of a search: what its query asks for.
fn holds(name: &str, words: &[&str]) -> bool {
    words.iter().all(|word| name.contains(word))
}

/// The `u32` at `offset` of a slot's bytes: `None` where the layout places it outside the slot.
fn u32_in(bytes: &[u8], offset: u64) -> Option<u32> {
    let at = usize::try_from(offset).ok()?;
    Some(u32::from_le_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))
}

/// The `u64` at `offset` of a slot's bytes: `None` where the layout places it outside the slot.
fn u64_in(bytes: &[u8], offset: u64) -> Option<u64> {
    let at = usize::try_from(offset).ok()?;
    Some(u64::from_le_bytes(bytes.get(at..at.checked_add(8)?)?.try_into().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What is typed narrows the cities the way the picker narrows its list: every word has to be in the name, and
    /// neither its case nor its accents tell two names apart.
    #[test]
    fn a_search_holds_every_word_of_what_is_typed() {
        let name = fold("San José");
        assert!(holds(&name, &[]));
        assert!(holds(&name, &["san"]));
        assert!(holds(&name, &["san", "jose"]));
        assert!(!holds(&name, &["san", "josa"]));
        assert!(holds(&fold("Zürich"), &["zurich"]));
    }

    /// A layout that places a field outside a slot reads nothing there, rather than a word of another field.
    #[test]
    fn a_field_outside_a_slot_reads_nothing() {
        let slot = [0u8; CITY_SLOT as usize];
        assert_eq!(u64_in(&slot, 0), Some(0));
        assert_eq!(u32_in(&slot, 0x0C), Some(0));
        assert_eq!(u64_in(&slot, 0x18), Some(0));
        assert_eq!(u32_in(&slot, CITY_SLOT - 2), None);
        assert_eq!(u64_in(&slot, CITY_SLOT - 4), None);
    }
}
