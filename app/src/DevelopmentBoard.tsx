// The Development view of the Growth tab: who gained or lost the most current ability across the whole career, from
// the records the app keeps of it (see `development_movers`). The filters, the sort and the page are worked out on the
// Rust side; this only asks, shows, and opens a player's profile. Nothing here writes to the game or reads its memory.

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./components/ui/button";
import { rowMenuProps } from "./EntityRowMenu";
import { developmentMovers } from "./editing";
import { AgeInputs, CheckInput, FilterBar, TextInput, whole } from "./FilterBar";
import { describeError, formatDate, formatMoney } from "./format";
import { growthText as text, playerListText, positionLabel } from "./labels";
import { PlayerPage } from "./PlayerProfile";
import { POSITION_ORDER } from "./PlayerFilters";
import { SelectField } from "./SelectField";
import { SortHeader, type ColumnOrder } from "./SortHeader";
import type { DevelopmentMover, DevelopmentMovers, MoverDirection, MoverQuery, MoverSort, PlayerSummary } from "./types";

/** How many rows a page holds; the core refuses more than 200. */
const PAGE = 50;

/** The youngest and oldest ages the filter takes, as the list's own filters do. */
const AGE_RANGE = { min: 0, max: 99 };

/** The least and most a change may be asked for, in ability points. */
const CHANGE_RANGE = { min: 1, max: 200 };

/** The periods the board compares over, in game days; `all` reaches back to each player's first record. */
const PERIODS = ["month", "quarter", "halfYear", "year", "all"] as const;
type Period = (typeof PERIODS)[number];

const DAYS: Record<Period, number | null> = {
  month: 30,
  quarter: 90,
  halfYear: 182,
  year: 365,
  all: null,
};

/** What the filters hold, as the inputs do: strings stay as typed. */
interface Filters {
  period: Period;
  direction: MoverDirection;
  minChange: string;
  minAge: string;
  maxAge: string;
  position: string;
  club: string;
  freeAgents: boolean;
}

const DEFAULT_FILTERS: Filters = {
  period: "year",
  direction: "up",
  minChange: "1",
  minAge: "",
  maxAge: "",
  position: "",
  club: "",
  freeAgents: false,
};

/** What the table is in until a header is clicked: the biggest gains first. */
const DEFAULT_ORDER: ColumnOrder<MoverSort> = { by: "change", ascending: false };

/** The columns whose first click sorts from A to Z; the numbers start with the highest. */
const FIRST_ASCENDING: ReadonlySet<MoverSort> = new Set<MoverSort>(["name", "club", "age"]);

/** The filter as the core takes it. */
function toQuery(filters: Filters, order: ColumnOrder<MoverSort>, offset: number): MoverQuery {
  return {
    days: DAYS[filters.period],
    direction: filters.direction,
    minChange: whole(filters.minChange, CHANGE_RANGE) ?? 1,
    minAge: whole(filters.minAge, AGE_RANGE) ?? null,
    maxAge: whole(filters.maxAge, AGE_RANGE) ?? null,
    position: filters.position || null,
    club: filters.club.trim() || null,
    freeAgents: filters.freeAgents,
    order: order.by,
    ascending: order.ascending,
    limit: PAGE,
    offset,
  };
}

/** How many of the filters are not the board's defaults, for the bar's count. */
function activeFilters(filters: Filters): number {
  return [
    filters.period !== DEFAULT_FILTERS.period,
    filters.direction !== DEFAULT_FILTERS.direction,
    filters.minChange !== DEFAULT_FILTERS.minChange,
    filters.minAge !== "",
    filters.maxAge !== "",
    filters.position !== "",
    filters.club.trim() !== "",
    filters.freeAgents,
  ].filter(Boolean).length;
}

/** The row as the profile's head takes it, while the full profile loads. */
function summaryOf(row: DevelopmentMover): PlayerSummary {
  return {
    uid: row.uid,
    name: row.name,
    fullName: null,
    dateOfBirth: null,
    age: row.age,
    nation: row.nation,
    nationUid: null,
    club: row.club,
    clubUid: row.clubUid,
    positions: row.positions,
    contractExpires: null,
    currentAbility: row.currentAbility,
    potentialAbility: row.potentialAbility,
  };
}

/** The signed change, "+5" or "-3". */
const signed = (change: number) => (change > 0 ? `+${change}` : String(change));

export function DevelopmentBoard({ version }: { version: number }) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [order, setOrder] = useState<ColumnOrder<MoverSort>>(DEFAULT_ORDER);
  const [found, setFound] = useState<DevelopmentMovers | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<PlayerSummary | null>(null);
  // The request whose answer may still be shown: one for a filter that has been changed since is left out.
  const seq = useRef(0);

  const request = useMemo(() => toQuery(filters, order, 0), [filters, order]);
  // The filters and the sort as one key, so that a change of either asks again.
  const requestKey = JSON.stringify(request);

  useEffect(() => {
    const ticket = ++seq.current;
    setLoading(true);
    // A page still being added belongs to the query before this one.
    setMore(false);
    setError(null);
    // Typing in the club box asks once the typing stops, not at every key.
    const timer = window.setTimeout(() => {
      developmentMovers(request).then(
        (page) => {
          if (ticket === seq.current) {
            setFound(page);
            setLoading(false);
          }
        },
        (e) => {
          if (ticket === seq.current) {
            setError(describeError(e));
            setLoading(false);
          }
        },
      );
    }, 200);
    return () => {
      window.clearTimeout(timer);
      seq.current++;
    };
    // `request` is the request `requestKey` stands for; the key is what changes when it does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, requestKey]);

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((old) => ({ ...old, [key]: value }));

  const clear = () => {
    setFilters(DEFAULT_FILTERS);
    setOrder(DEFAULT_ORDER);
  };

  const sortBy = (by: MoverSort) =>
    setOrder({ by, ascending: order.by === by ? !order.ascending : FIRST_ASCENDING.has(by) });

  const loadMore = () => {
    if (found === null || more) {
      return;
    }
    const ticket = seq.current;
    setMore(true);
    setError(null);
    developmentMovers(toQuery(filters, order, found.rows.length)).then(
      (page) => {
        if (ticket === seq.current) {
          setFound((old) =>
            old === null
              ? page
              : { ...old, rows: [...old.rows, ...page.rows], total: page.total, since: page.since ?? old.since },
          );
        }
      },
      (e) => {
        if (ticket === seq.current) {
          setError(describeError(e));
        }
      },
    ).finally(() => {
      if (ticket === seq.current) {
        setMore(false);
      }
    });
  };

  const rows = found?.rows ?? [];
  const total = found?.total ?? 0;
  const active = activeFilters(filters);
  const reading = loading && found === null;

  return (
    <div className="workspace">
      <section className="home" aria-label={text.board.tab} aria-busy={loading || undefined}>
        <div className="squad-actions" role="group" aria-label={text.board.tab}>
          <div className="filter-field">
            <span>{text.board.period}</span>
            <SelectField
              value={filters.period}
              options={PERIODS.map((period) => ({ value: period, label: text.board.periods[period] }))}
              onChange={(next) => set("period", next as Period)}
              label={text.board.period}
              className="w-full"
            />
          </div>
          <div className="filter-field">
            <span>{text.board.direction}</span>
            <SelectField
              value={filters.direction}
              options={(Object.keys(text.board.directions) as MoverDirection[]).map((direction) => ({
                value: direction,
                label: text.board.directions[direction],
              }))}
              onChange={(next) => set("direction", next as MoverDirection)}
              label={text.board.direction}
              className="w-full"
            />
          </div>
          <label className="filter-field">
            <span>{text.board.minChange}</span>
            <input
              type="number"
              min={CHANGE_RANGE.min}
              max={CHANGE_RANGE.max}
              step={1}
              value={filters.minChange}
              onChange={(event) => set("minChange", event.currentTarget.value)}
            />
          </label>
        </div>

        <FilterBar active={active} onClear={clear}>
          <div className="filter-field">
            <span>{playerListText.filters.position}</span>
            <SelectField
              value={filters.position}
              options={[
                { value: "", label: playerListText.filters.any },
                ...POSITION_ORDER.map((key) => ({ value: key, label: positionLabel(key) })),
              ]}
              onChange={(next) => set("position", next)}
              label={playerListText.filters.position}
              className="w-full"
            />
          </div>
          <TextInput label={playerListText.filters.club} value={filters.club} onChange={(next) => set("club", next)} />
          <AgeInputs
            min={{ value: filters.minAge, onChange: (next) => set("minAge", next) }}
            max={{ value: filters.maxAge, onChange: (next) => set("maxAge", next) }}
          />
          <CheckInput
            label={playerListText.filters.freeAgentsOnly}
            value={filters.freeAgents}
            onChange={(next) => set("freeAgents", next)}
          />
        </FilterBar>

        {error !== null && (
          <div className="banner" role="alert">
            {text.board.failed(error)}
          </div>
        )}

        <p className="note squad-hint" role="status">
          {reading ? text.board.reading : found === null ? "" : text.board.summary(total, found.since && formatDate(found.since))}
        </p>

        <div className="squad-table-wrap">
          <table className="grid" aria-label={text.board.tab}>
            <thead>
              <tr>
                <SortHeader
                  by="name"
                  order={order}
                  onSort={sortBy}
                  label={playerListText.columns.name}
                  title={text.sortBy(playerListText.columns.name)}
                />
                <SortHeader
                  by="club"
                  order={order}
                  onSort={sortBy}
                  label={playerListText.columns.club}
                  title={text.sortBy(playerListText.columns.club)}
                />
                <th>{playerListText.columns.positions}</th>
                <SortHeader
                  by="age"
                  className="num"
                  order={order}
                  onSort={sortBy}
                  label={playerListText.columns.age}
                  title={text.sortBy(playerListText.columns.age)}
                />
                <th className="num">{text.board.columns.before}</th>
                <SortHeader
                  by="change"
                  className="num"
                  order={order}
                  onSort={sortBy}
                  label={text.board.columns.change}
                  title={text.sortBy(text.board.columns.change)}
                />
                <SortHeader
                  by="currentAbility"
                  className="num"
                  order={order}
                  onSort={sortBy}
                  label={playerListText.columns.currentAbility}
                  title={text.sortBy(playerListText.columns.currentAbility)}
                />
                <SortHeader
                  by="potentialAbility"
                  className="num"
                  order={order}
                  onSort={sortBy}
                  label={playerListText.columns.potentialAbility}
                  title={text.sortBy(playerListText.columns.potentialAbility)}
                />
                <SortHeader
                  by="value"
                  className="num"
                  order={order}
                  onSort={sortBy}
                  label={text.board.columns.value}
                  title={text.sortBy(text.board.columns.value)}
                />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.uid}
                  {...rowMenuProps("player", row.name, row.uid)}
                  tabIndex={0}
                  onClick={(event) => {
                    // Nothing in the row is a control yet; the guard keeps it so if one is added.
                    if ((event.target as HTMLElement).closest("button, a, input, [role='checkbox']")) return;
                    setOpened(summaryOf(row));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.target === event.currentTarget) {
                      event.preventDefault();
                      setOpened(summaryOf(row));
                    }
                  }}
                >
                  <td>{row.name}</td>
                  <td>{row.club ?? "—"}</td>
                  <td>{row.positions.map(positionLabel).join(", ") || "—"}</td>
                  <td className="num">{row.age ?? "—"}</td>
                  <td className="num">{row.previousAbility}</td>
                  <td className={`num ability-change ${row.change > 0 ? "good" : "bad"}`}>{signed(row.change)}</td>
                  <td className="num">{row.currentAbility}</td>
                  <td className="num">{row.potentialAbility}</td>
                  <td className="num">{row.transferValue === null ? "—" : formatMoney(row.transferValue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {found !== null && rows.length === 0 && (
            <p className="empty">{found.recording ? text.board.empty : text.board.noRecords}</p>
          )}
        </div>

        {found !== null && rows.length < total && (
          <div className="squad-actions">
            <Button type="button" variant="outline" disabled={more} title={text.board.showMoreTitle} onClick={loadMore}>
              {more ? text.board.reading : text.board.showMore(rows.length, total)}
            </Button>
          </div>
        )}

        <p className="note squad-hint">{text.board.hint}</p>
      </section>

      {opened && <PlayerPage player={opened} version={version} onClose={() => setOpened(null)} />}
    </div>
  );
}
