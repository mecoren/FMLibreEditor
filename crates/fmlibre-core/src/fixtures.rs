//! The matches the game holds, and the rounds a cup's make.
//!
//! A cup stage keeps no list of its ties: its +0xC0 is not the list of a club's records that `stages.rs` reads, and its
//! +0x90 is not a list of fixtures. The matches themselves say what they belong to, though: a match not played yet is
//! a `sicomps::FIXTURE`, and one played a `sicomps::FIXTURE_RESULT`, which adds the score; both hold their two teams,
//! their date, and a pointer to a `db::FIXTURE_NAME`. That name holds the competition (`db::COMP`) and the names of the
//! phase and the round the match belongs to, each a `db::STAGE_NAME` whose text is an FM string.
//!
//! Neither class's objects are pooled, so one pass over the game's data memory finds them, by their RTTI names (see
//! `rtti.rs`). The pass reads gigabytes and takes tens of seconds, so what it finds is kept as the rounds the matches
//! make, for as long as this save is loaded: one round per competition and per pair of names, of the latest season the
//! round has matches in. Only reads memory.
//!
//! The offsets are the ones `docs/recon/fm27-fixtures.md` read beside the game: the score of a result added up to the
//! Premier League's and Serie A's own tables with no difference for the season's played matches, and 58,289 results
//! were enumerated. The game keeps a match more than once, sometimes three or four times, with the same score: a round
//! keeps one of them.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, PoisonError};

use fmlibre_mem::is_user_pointer;

use crate::date::FmDate;
use crate::locate::game_date_from;
use crate::profile::CompetitionStageLayout;
use crate::rtti;
use crate::session::Session;
use crate::standings::StandingsError;
use crate::text::read_fm_string;

/// From how many days between two matches of a round a season is taken to be another: a round is played within days,
/// and a postponed match within months, where the same round of the season before is about a year later.
const SEASON_GAP: i64 = 180;

/// A match of a round: its two teams, the day it is played, and its score once it is played.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CupTie {
    /// The `db::TEAM` of the home side, and of the away side.
    pub home: u64,
    pub away: u64,
    pub date: FmDate,
    pub home_goals: Option<u16>,
    pub away_goals: Option<u16>,
}

/// The matches of one competition in one round of one season, as the game's names give it: a cup round, a qualifying
/// round, or a group of one. `round` is the name the game gives the round, and `phase` the name of the phase it is in
/// (a league phase, a qualifying route), where each is set; a league's matches name neither and make no round.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CupRound {
    /// The address of a `db::FIXTURE_NAME` the round's matches name: the same while the save is loaded, so it names
    /// the round the window follows.
    pub id: u64,
    pub competition_uid: u32,
    pub phase: Option<String>,
    pub round: Option<String>,
    pub ties: Vec<CupTie>,
}

impl CupRound {
    /// What the round is called: the name of its round, under the name of its phase where the game gives both, as a
    /// phase's two routes (a champions' and a league's) play rounds of the same name.
    pub fn name(&self) -> Option<String> {
        match (&self.phase, &self.round) {
            (Some(phase), Some(round)) => Some(format!("{phase} · {round}")),
            (Some(phase), None) => Some(phase.clone()),
            (None, Some(round)) => Some(round.clone()),
            (None, None) => None,
        }
    }

    /// Whether the round is played as a league, a league phase or a group: a team plays more than twice in it. Such a
    /// round has its table on the page already, and its matches are not ties.
    pub fn played_as_a_league(&self) -> bool {
        let mut plays: HashMap<u64, usize> = HashMap::new();
        for tie in &self.ties {
            for team in [tie.home, tie.away] {
                let plays = plays.entry(team).or_default();
                *plays += 1;
                if *plays > 2 {
                    return true;
                }
            }
        }
        false
    }
}

/// The rounds the matches make, and how many saves the game had loaded when they were read (see `standings.rs`): none
/// until the standings page first asks for a stage, and read again once the game has loaded another save.
pub(crate) type CupRoundsCache = Option<(Option<u64>, Arc<Vec<CupRound>>)>;

/// A match as the pass found it, before its round's names are looked at: the name it points at, and what it holds.
struct RawMatch {
    name: u64,
    tie: CupTie,
}

/// What a `db::FIXTURE_NAME` holds: the competition the match belongs to, and the names of the phase and the round.
struct FixtureName {
    competition: u32,
    phase: Option<String>,
    round: Option<String>,
}

/// What makes a round: one competition's phase and round name, as the game's own screens word them.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct RoundKey {
    competition: u32,
    phase: Option<String>,
    round: Option<String>,
}

impl Session {
    /// The rounds of every competition the game's matches name, of the latest season each round has matches in. Read
    /// the first time it is asked for, and kept until the game has loaded another save. Only reads memory.
    pub fn cup_rounds(&self) -> Result<Arc<Vec<CupRound>>, StandingsError> {
        let layout = self.layout.competition_stage.as_ref().ok_or(StandingsError::NotInLayout)?;
        let loads = self.loads();
        if let Some(rounds) = self.cached_cup_rounds(loads) {
            return Ok(rounds);
        }
        // One read at a time: a page asking while another reads waits for that pass rather than read again.
        let _scanning = self.cup_rounds_scan.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(rounds) = self.cached_cup_rounds(loads) {
            return Ok(rounds);
        }
        let found = Arc::new(self.scan_cup_rounds(layout)?);
        *self.cup_rounds.lock().unwrap_or_else(PoisonError::into_inner) = Some((loads, Arc::clone(&found)));
        Ok(found)
    }

    /// The rounds read before, those that were read with `loads` saves loaded: none when the game has loaded another
    /// save since, as the matches of that one are to be read.
    fn cached_cup_rounds(&self, loads: Option<u64>) -> Option<Arc<Vec<CupRound>>> {
        let cached = self.cup_rounds.lock().unwrap_or_else(PoisonError::into_inner).clone();
        cached.filter(|(then, _)| *then == loads).map(|(_, rounds)| rounds)
    }

    /// Every match the game holds, made into the rounds its names give. A build whose layout names no class of a
    /// match, or whose classes the game does not have, has none: the page keeps the league stages alone.
    fn scan_cup_rounds(&self, layout: &CompetitionStageLayout) -> Result<Vec<CupRound>, StandingsError> {
        if layout.fixture_class.is_empty() || layout.result_class.is_empty() {
            return Ok(Vec::new());
        }
        let fixtures = rtti::vtables(&self.process, &self.plugin, &layout.fixture_class);
        let results = rtti::vtables(&self.process, &self.plugin, &layout.result_class);
        let vtables: Vec<u64> = fixtures.iter().chain(results.iter()).copied().collect();
        if vtables.is_empty() {
            return Ok(Vec::new());
        }
        // One pass over the game's memory finds both classes' objects.
        let found = rtti::objects(&self.process, &self.plugin, &vtables)?;
        let mut names: HashMap<u64, Option<FixtureName>> = HashMap::new();
        let mut read = Vec::new();
        for vtable in &fixtures {
            for &address in found.get(vtable).into_iter().flatten() {
                read.extend(self.read_match(address, layout, false, &mut names));
            }
        }
        for vtable in &results {
            for &address in found.get(vtable).into_iter().flatten() {
                read.extend(self.read_match(address, layout, true, &mut names));
            }
        }
        Ok(group_rounds(read, &names))
    }

    /// One match, where what is at its address holds one: two teams, a name, and a date a game could be played on. A
    /// result's score is read too. `None` where it does not, as a word of another object may hold a vtable's address.
    fn read_match(
        &self,
        address: u64,
        layout: &CompetitionStageLayout,
        played: bool,
        names: &mut HashMap<u64, Option<FixtureName>>,
    ) -> Option<RawMatch> {
        let length = usize::try_from(if played { layout.result_bytes } else { layout.fixture_bytes }).ok()?;
        let bytes = self.process.read_bytes(address, length).ok()?;
        let word = |at: u64| u64_in(&bytes, at);
        let home = word(layout.fixture_home).filter(|&team| is_user_pointer(team))?;
        let away = word(layout.fixture_away).filter(|&team| is_user_pointer(team))?;
        if home == away {
            return None;
        }
        let name = word(layout.fixture_name).filter(|&at| is_user_pointer(at))?;
        let date = u32_in(&bytes, layout.fixture_date).and_then(game_date_from)?;
        let goals = if played {
            Some((
                u16::from(byte_in(&bytes, layout.result_home_goals)?),
                u16::from(byte_in(&bytes, layout.result_away_goals)?),
            ))
        } else {
            None
        };
        let (home_goals, away_goals) = goals.map_or((None, None), |(home, away)| (Some(home), Some(away)));
        names.entry(name).or_insert_with(|| self.read_fixture_name(name, layout));
        Some(RawMatch { name, tie: CupTie { home, away, date, home_goals, away_goals } })
    }

    /// What the `db::FIXTURE_NAME` at `address` holds, where it names a round: its competition, and the names of its
    /// phase and its round. A league's matches name neither phase nor round, and make no round.
    fn read_fixture_name(&self, address: u64, layout: &CompetitionStageLayout) -> Option<FixtureName> {
        let fields = self.layout.competition.as_ref()?;
        let word = |at: u64| self.process.read_u64(address + at).ok().filter(|&at| is_user_pointer(at));
        // A stage's name is a `db::STAGE_NAME`, which points at its text (see `stage_name_text`). The text is an FM
        // string, which is four-byte aligned rather than eight: `read_fm_string` checks what it points at.
        let stage_name = |at: u64| {
            word(at)
                .and_then(|stage| self.process.read_u64(stage + layout.stage_name_text).ok())
                .and_then(|at| read_fm_string(&self.process, at))
        };
        let competition = word(layout.fixture_name_competition)?;
        let uid = self.process.read_u32(competition + fields.uid).ok().filter(|&uid| uid != 0)?;
        let phase = stage_name(layout.fixture_name_phase);
        let round = stage_name(layout.fixture_name_round);
        if phase.is_none() && round.is_none() {
            return None;
        }
        Some(FixtureName { competition: uid, phase, round })
    }
}

/// The rounds the matches make: each round one competition's phase and round name, of the latest season it has matches
/// in, each match kept once however many times the game wrote it.
fn group_rounds(read: Vec<RawMatch>, names: &HashMap<u64, Option<FixtureName>>) -> Vec<CupRound> {
    // By competition and by the pair of names, with the first of the names' addresses: the same round names the same
    // matches in the latest season only, as the round is cut to that season below.
    let mut groups: BTreeMap<RoundKey, (u64, Vec<CupTie>)> = BTreeMap::new();
    for raw in read {
        let Some(Some(name)) = names.get(&raw.name) else {
            continue;
        };
        let key = RoundKey { competition: name.competition, phase: name.phase.clone(), round: name.round.clone() };
        let group = groups.entry(key).or_insert((raw.name, Vec::new()));
        group.0 = group.0.min(raw.name);
        group.1.push(raw.tie);
    }
    let mut rounds = Vec::new();
    for (key, (id, mut ties)) in groups {
        ties.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.home.cmp(&b.home)).then_with(|| a.away.cmp(&b.away)));
        // The latest season the round has matches in: the matches after the last gap of months. A season's round is
        // played within days, and the season before's round is about a year earlier.
        let mut first = 0;
        for index in 1..ties.len() {
            if ties[index].date > ties[index - 1].date.plus_days(SEASON_GAP) {
                first = index;
            }
        }
        ties.drain(..first);
        ties = one_of_each(ties);
        rounds.push(CupRound { id, competition_uid: key.competition, phase: key.phase, round: key.round, ties });
    }
    rounds
}

/// The matches with each kept once: the game writes the same (home team, away team, day) more than once, with the same
/// score, and a result's copy is the one that has it.
fn one_of_each(ties: Vec<CupTie>) -> Vec<CupTie> {
    let mut kept: HashMap<(u64, u64, i64), usize> = HashMap::new();
    let mut unique: Vec<CupTie> = Vec::new();
    for tie in ties {
        let key = (tie.home, tie.away, tie.date.to_number());
        match kept.get(&key) {
            Some(&at) => {
                if unique[at].home_goals.is_none() && tie.home_goals.is_some() {
                    unique[at] = tie;
                }
            }
            None => {
                kept.insert(key, unique.len());
                unique.push(tie);
            }
        }
    }
    unique
}

/// The `u8` at `offset` of a match's bytes: `None` where the layout places it outside them.
fn byte_in(bytes: &[u8], offset: u64) -> Option<u8> {
    bytes.get(usize::try_from(offset).ok()?).copied()
}

/// The `u32` at `offset` of a match's bytes: `None` where the layout places it outside them.
fn u32_in(bytes: &[u8], offset: u64) -> Option<u32> {
    let at = usize::try_from(offset).ok()?;
    Some(u32::from_le_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))
}

/// The `u64` at `offset` of a match's bytes: `None` where the layout places it outside them.
fn u64_in(bytes: &[u8], offset: u64) -> Option<u64> {
    let at = usize::try_from(offset).ok()?;
    Some(u64::from_le_bytes(bytes.get(at..at.checked_add(8)?)?.try_into().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(year: u16, month: u8, day: u8) -> FmDate {
        FmDate { year, month, day }
    }

    fn tie(home: u64, date: FmDate, goals: Option<(u16, u16)>) -> CupTie {
        let (home_goals, away_goals) = goals.map_or((None, None), |(home, away)| (Some(home), Some(away)));
        CupTie { home, away: home + 8, date, home_goals, away_goals }
    }

    fn name(competition: u32, phase: Option<&str>, round: Option<&str>) -> Option<FixtureName> {
        Some(FixtureName { competition, phase: phase.map(str::to_owned), round: round.map(str::to_owned) })
    }

    /// A round keeps the matches of the latest season it has matches in: the round of the season before is a year
    /// earlier, and its matches would be counted twice otherwise.
    #[test]
    fn a_round_keeps_the_latest_season_it_has_matches_in() {
        let names = HashMap::from([(0x1000, name(1, None, Some("第二轮")))]);
        let read = vec![
            RawMatch { name: 0x1000, tie: tie(0x10, date(2033, 9, 1), Some((1, 0))) },
            RawMatch { name: 0x1000, tie: tie(0x20, date(2033, 9, 2), Some((2, 0))) },
            RawMatch { name: 0x1000, tie: tie(0x30, date(2034, 9, 1), Some((0, 0))) },
        ];
        let rounds = group_rounds(read, &names);
        assert_eq!(rounds.len(), 1);
        assert_eq!(rounds[0].ties.len(), 1);
        assert_eq!(rounds[0].ties[0].home, 0x30);
        assert_eq!(rounds[0].name().as_deref(), Some("第二轮"));
    }

    /// A phase's two routes play rounds of the same name: the round is named under its phase, so its tab tells them
    /// apart.
    #[test]
    fn a_round_of_a_phase_is_named_under_it() {
        let round = |phase: Option<&str>, round: Option<&str>| CupRound {
            id: 0x1000,
            competition_uid: 1,
            phase: phase.map(str::to_owned),
            round: round.map(str::to_owned),
            ties: Vec::new(),
        };
        assert_eq!(round(Some("冠军之路"), Some("资格赛第三轮")).name().as_deref(), Some("冠军之路 · 资格赛第三轮"));
        assert_eq!(round(Some("联赛之路"), None).name().as_deref(), Some("联赛之路"));
        assert_eq!(round(None, Some("决赛")).name().as_deref(), Some("决赛"));
        assert_eq!(round(None, None).name(), None);
    }

    /// A postponed match is of its round still: a gap of months within a season does not make one.
    #[test]
    fn a_postponed_match_stays_in_its_round() {
        let names = HashMap::from([(0x1000, name(1, None, Some("第一轮")))]);
        let read = vec![
            RawMatch { name: 0x1000, tie: tie(0x10, date(2034, 8, 1), Some((1, 0))) },
            RawMatch { name: 0x1000, tie: tie(0x20, date(2034, 12, 15), None) },
        ];
        let rounds = group_rounds(read, &names);
        assert_eq!(rounds[0].ties.len(), 2);
    }

    /// The game writes a match more than once, and a result's copy holds the score: one of each is kept, with it.
    #[test]
    fn a_match_written_twice_is_kept_once_with_its_score() {
        let names = HashMap::from([(0x1000, name(1, None, Some("决赛")))]);
        let read = vec![
            RawMatch { name: 0x1000, tie: tie(0x10, date(2034, 5, 20), None) },
            RawMatch { name: 0x1000, tie: tie(0x10, date(2034, 5, 20), Some((2, 1))) },
            RawMatch { name: 0x1000, tie: tie(0x10, date(2034, 5, 20), Some((2, 1))) },
        ];
        let rounds = group_rounds(read, &names);
        assert_eq!(rounds[0].ties.len(), 1);
        assert_eq!(rounds[0].ties[0].home_goals, Some(2));
        assert_eq!(rounds[0].ties[0].away_goals, Some(1));
    }

    /// A league's matches name no round, and a round whose teams play more than twice is a league, a league phase or
    /// a group, whose table the page shows already.
    #[test]
    fn a_league_makes_no_round() {
        // A layout of no phase and no round is what a league's matches name, and the pass reads no round for them.
        let names = HashMap::from([(0x1000, None)]);
        let read = vec![RawMatch { name: 0x1000, tie: tie(0x10, date(2034, 9, 1), None) }];
        assert!(group_rounds(read, &names).is_empty());

        let round = CupRound {
            id: 0x1000,
            competition_uid: 1,
            phase: Some("小组赛阶段".to_owned()),
            round: Some("一组".to_owned()),
            ties: vec![
                tie(0x10, date(2034, 9, 1), None),
                tie(0x10, date(2034, 9, 8), None),
                tie(0x10, date(2034, 9, 15), None),
            ],
        };
        assert!(round.played_as_a_league());
        let knockout =
            CupRound { ties: vec![tie(0x10, date(2034, 9, 1), None), tie(0x10, date(2034, 9, 8), None)], ..round };
        assert!(!knockout.played_as_a_league());
    }

    /// A layout that places a field outside a match's bytes reads nothing there, rather than a word of another field.
    #[test]
    fn a_field_outside_a_match_reads_nothing() {
        let bytes = [0u8; 0x58];
        assert_eq!(u64_in(&bytes, 0), Some(0));
        assert_eq!(u32_in(&bytes, 0x4C), Some(0));
        assert_eq!(byte_in(&bytes, 0x57), Some(0));
        assert_eq!(byte_in(&bytes, 0x58), None);
        assert_eq!(u32_in(&bytes, 0x56), None);
        assert_eq!(u64_in(&bytes, 0x52), None);
    }
}
