// A member of staff's development, from the records the app keeps of a career (see `staff_progress`): the note under
// the abilities in the profile's header, and the Development tab with his abilities over time and the attributes that
// changed. Nothing here writes to the game, or reads it: the records are the app's own.

import { useState } from "react";
import { formatDate } from "./format";
import {
  profileText,
  progressText as text,
  STAFF_ATTRIBUTE_LABELS,
  staffProgressText,
  type StaffAttributeKey,
} from "./labels";
import { changeTitle, LineChart } from "./PlayerProgress";
import type { Loaded, PanelIds } from "./ProfileParts";
import {
  attributeChanges,
  CURRENT_ABILITY,
  DEFAULT_RANGE,
  POTENTIAL_ABILITY,
  rangesOf,
  referenceOf,
  type ProgressRange,
} from "./progress";
import type { StaffProgress } from "./types";

/** "▲" for a value that rose, "▼" for one that fell. */
const mark = (delta: number) => (delta > 0 ? "▲" : "▼");

interface StaffProgressTabProps {
  loaded: Loaded<StaffProgress> | null;
  panel: PanelIds;
}

/**
 * The Development tab of a member of staff's profile: a period to look back over, where the records reach back far
 * enough for a choice, his abilities as lines over the game's time, and the attributes that changed, the most first.
 * With no record before today's, it says how the records come about instead.
 */
export function StaffProgressTab({ loaded, panel }: StaffProgressTabProps) {
  const [range, setRange] = useState<ProgressRange>(DEFAULT_RANGE);
  const progress = loaded?.details;

  return (
    <div className="progress-tab" role="tabpanel" id={panel.id} aria-labelledby={panel.labelledBy}>
      {!loaded && (
        <p className="profile-status" role="status">
          {text.loading}
        </p>
      )}
      {loaded?.error !== undefined && (
        <div className="banner" role="alert">
          {text.failed(loaded.error)}
        </div>
      )}
      {progress &&
        (progress.dates.length < 2 ? (
          <div className="progress-empty">
            <h3>{progress.recording ? text.emptyTitle : text.offTitle}</h3>
            <p>{progress.recording ? staffProgressText.emptyText : text.offText}</p>
          </div>
        ) : (
          <StaffProgressBody progress={progress} range={range} onRange={setRange} />
        ))}
    </div>
  );
}

interface StaffProgressBodyProps {
  progress: StaffProgress;
  range: ProgressRange;
  onRange: (range: ProgressRange) => void;
}

function StaffProgressBody({ progress, range, onRange }: StaffProgressBodyProps) {
  const ranges = rangesOf(progress);
  // A period the records do not reach back past shows all of them, as "all" does.
  const shown = ranges.includes(range) ? range : "all";
  const reference = referenceOf(progress, shown) ?? 0;
  const dates = progress.dates.slice(reference);
  const series = (field: string) => progress.series[field]?.slice(reference);
  const current = series(CURRENT_ABILITY);
  // A potential below zero is a range the game has yet to settle, not a number to draw.
  const potential = series(POTENTIAL_ABILITY)?.map((value) => (value !== null && value > 0 ? value : null));
  const changes = [...attributeChanges(progress, reference)].sort(
    ([a, one], [b, other]) =>
      Math.abs(other.to - other.from) - Math.abs(one.to - one.from) || labelOf(a).localeCompare(labelOf(b)),
  );

  return (
    <>
      <div className="progress-head">
        {ranges.length > 1 && (
          <div className="squad-teams" role="group" aria-label={text.rangeLabel}>
            {ranges.map((id) => (
              <button key={id} type="button" aria-pressed={id === shown} onClick={() => onRange(id)}>
                {text.ranges[id]}
              </button>
            ))}
          </div>
        )}
        <p className="progress-recorded">{text.recorded(progress.dates.length - 1, formatDate(progress.dates[0]))}</p>
      </div>

      {current && (
        <section className="profile-group">
          <h3>{text.abilityTitle}</h3>
          <LineChart
            title={text.abilityTitle}
            dates={dates}
            lines={[
              { key: "current", label: profileText.currentAbility, values: current },
              ...(potential?.some((point) => point !== null)
                ? [{ key: "potential", label: profileText.potentialAbility, values: potential }]
                : []),
            ]}
            shown={String}
            whole
            most={200}
          />
        </section>
      )}

      <section className="profile-group">
        <h3>{text.attributesTitle}</h3>
        {changes.length === 0 ? (
          <p className="note">{text.noAttributeChanges(formatDate(dates[0]))}</p>
        ) : (
          <dl className="stats progress-changes">
            {changes.map(([key, change]) => {
              const delta = change.to - change.from;
              // Every staff attribute is better the higher it is, unlike some of a player's.
              const good = delta > 0;
              return (
                <div key={key} className="stat" title={changeTitle(change)}>
                  <dt>{labelOf(key)}</dt>
                  <dd>
                    <span className="progress-from">{change.from}</span>
                    <span className="progress-arrow" aria-hidden="true">
                      →
                    </span>
                    <span className="progress-to">{change.to}</span>
                    <span className={`progress-delta ${good ? "good" : "bad"}`}>
                      <span className="trend-mark" aria-hidden="true">
                        {mark(delta)}
                      </span>
                      {Math.abs(delta)}
                    </span>
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
    </>
  );
}

/** A staff attribute's name, or its key where the language has none. */
const labelOf = (key: string) => STAFF_ATTRIBUTE_LABELS[key as StaffAttributeKey] ?? key;
