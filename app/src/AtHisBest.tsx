// Above the attributes of a player while the profile is read: At his best, the actions of the squad tab's Team at its
// best for him alone — heal, inspire, refresh, and his cohesion with his club and how well he knows its tactic at their
// best — with one Undo.

import { useContext, useEffect, useRef, useState } from "react";
import { changeLog, playerAtHisBest, undoBatch } from "./editing";
import { describeError } from "./format";
import { fieldLabel, massEditText, profileText, squadText, teamActionName } from "./labels";
import { undoFailureLines } from "./massDraft";
import type { PlayerDetails } from "./types";
import { EditorContext, useEditSession } from "./useProfileEditing";

/** What the last At his best, or the undo of it, came to. */
interface Outcome {
  message: string;
  /** Whether the message is why it did not happen. */
  failed: boolean;
  /** Under the message: the steps left out and what the game refused, as lines of text. */
  problems: string[];
  /** The batch the Undo beside the message takes back; null when nothing was written, or once it is undone. */
  batch: number | null;
}

/** Most refusals the line under the button lists. */
const PROBLEMS_SHOWN = 5;

/**
 * At his best, with what it wrote, the steps it had to leave out, and the button that takes it back. It waits while the
 * game cannot be written to, and says why. Not there while the profile is edited: the inputs hold the attributes then.
 */
export function AtHisBest({ details }: { details: PlayerDetails }) {
  const uid = details.uid;
  const { editable, readOnlyNote, onEdited } = useContext(EditorContext);
  const editing = useEditSession() !== null;
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const alive = useRef(true);
  const resultBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // An undo takes its button away with it: focus goes to the line that says what it did, so that someone using the
  // keyboard stays here.
  useEffect(() => {
    if (outcome && document.activeElement === document.body) {
      resultBox.current?.focus();
    }
  }, [outcome]);

  if (editing) {
    return null;
  }

  /** Writes with `task`; the button that started it is only dimmed meanwhile (aria-disabled), so it keeps focus. */
  const write = async (task: () => Promise<Outcome>) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const done = await task();
      if (alive.current) {
        setOutcome(done);
      }
      // The game has changed: the lists, the profile and the change log read it again.
      onEdited();
    } catch (e) {
      if (alive.current) {
        setOutcome({ message: describeError(e), failed: true, problems: [], batch: null });
      }
    } finally {
      if (alive.current) {
        setBusy(false);
      }
    }
  };

  const best = () =>
    write(async () => {
      const report = await playerAtHisBest(uid);
      // The steps that could not run, named with why, above what the game refused one value at a time.
      const left = report.skipped.map(({ action, reason }) =>
        squadText.atItsBestSkipped(teamActionName(action), describeError(reason)),
      );
      const lines = report.failed
        .slice(0, PROBLEMS_SHOWN)
        .map(({ field, error }) => `${fieldLabel("player", field)}: ${describeError(error)}`);
      const more = report.failed.length - PROBLEMS_SHOWN;
      return {
        message: squadText.written(report.applied),
        failed: false,
        problems: more > 0 ? [...left, ...lines, massEditText.more(more)] : [...left, ...lines],
        batch: report.applied > 0 ? report.batch : null,
      };
    });

  const undo = (batch: number) =>
    write(async () => {
      const done = await undoBatch(batch);
      // The log names the fields behind the changes that could not be taken back.
      const log = done.failed.length > 0 ? await changeLog().catch(() => []) : [];
      return {
        message: profileText.maxAttributesUndone(done.undone),
        failed: false,
        problems: undoFailureLines(done.failed, log),
        batch: null,
      };
    });

  return (
    <div className="attribute-actions">
      <div className="attribute-buttons">
        <button
          type="button"
          className="max-toggle"
          disabled={!editable}
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          data-tip={editable ? profileText.atHisBestTitle : readOnlyNote}
          onClick={() => void best()}
        >
          {profileText.atHisBest}
        </button>
      </div>
      {/* A live region that is always there, so that it is read out when it fills; it takes no room while empty. */}
      <div ref={resultBox} className="squad-result" role="status" tabIndex={-1}>
        {outcome && (
          <>
            <div className="squad-result-line">
              <p className={outcome.failed ? "error" : undefined}>{outcome.message}</p>
              {outcome.batch !== null && (
                <button
                  type="button"
                  className="max-toggle"
                  aria-disabled={busy || undefined}
                  data-tip={squadText.undoTitle}
                  onClick={() => outcome.batch !== null && void undo(outcome.batch)}
                >
                  {squadText.undo}
                </button>
              )}
            </div>
            {outcome.problems.length > 0 && (
              <ul className="edit-problems">
                {outcome.problems.map((problem, index) => (
                  <li key={index}>{problem}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
