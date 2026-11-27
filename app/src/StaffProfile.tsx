import { Fragment, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AttributeActions } from "./AttributeActions";
import { EditableValue } from "./EditControls";
import { changeStaffJob, offeredStaffJobs } from "./editing";
import { describeError } from "./format";
import {
  jobLabel,
  profileText,
  progressText,
  STAFF_ATTRIBUTE_LABELS,
  staffProgressText,
  type StaffAttributeKey,
} from "./labels";
import { MoveButton } from "./MoveDialog";
import { ClubLogo, NationFlag, PersonFace, PICTURE_SIZE, WithPicture } from "./Picture";
import { AbilityTrend } from "./PlayerProgress";
import { ReleaseButton } from "./ReleaseDialog";
import {
  attributeRow,
  Born,
  ContractDates,
  Fact,
  personalityRows,
  ProfileFrame,
  RatingGroup,
  ReputationBars,
  useProfileDetails,
  WageFact,
  type RatingRow,
} from "./ProfileParts";
import { SelectField } from "./SelectField";
import { StaffProgressTab } from "./StaffProgress";
import type { StaffContract, StaffDetails, StaffProgress, StaffSummary } from "./types";
import { EditorContext, useProfileEditing } from "./useProfileEditing";

// Attributes in the order FM lists them, by group.
const COACHING: StaffAttributeKey[] = [
  "attacking", "defending", "fitness", "goalkeeping", "possession", "set_pieces", "tactical", "technical",
  "working_with_youngsters",
];
const MENTAL: StaffAttributeKey[] = ["authority", "determination", "motivating", "people_management"];
const KNOWLEDGE: StaffAttributeKey[] = [
  "data_analysis", "judging_ability", "judging_potential", "judging_staff", "negotiating", "tactical_knowledge",
];
const MEDICAL: StaffAttributeKey[] = ["physiotherapy", "sports_science"];

/** The game stores these two as shown (1–20); every other attribute is stored as 0–100. */
const STORED_AS_SHOWN = new Set<string>(["working_with_youngsters", "authority"]);

/**
 * The pages of a member of staff's profile under its head: what the editor reads of him, and how he developed (see
 * `StaffProgress`). A staff profile has no page FM prints, as a player's does.
 */
type StaffTab = "overview" | "progress";

const PAGES: readonly StaffTab[] = ["overview", "progress"];

const TAB_LABELS: Record<StaffTab, string> = {
  overview: progressText.tabs.overview,
  progress: progressText.tabs.progress,
};

/** A page by the value a tab carries; a value that names none is the overview. */
const readTab = (value: string): StaffTab => (value === "progress" ? "progress" : "overview");

/** The page the profile last shown was on: the next member opens on it too, as the next player does. */
let lastTab: StaffTab = "overview";

/** The "You" badge of the manager the user controls. */
export function HumanBadge() {
  return (
    <span className="tag you" title={profileText.youTitle}>
      {profileText.you}
    </span>
  );
}

/**
 * Where a member of staff works: the club, "Unemployed" when they have no job at all, and nothing
 * when they have a job at a team whose club is unknown.
 */
export function employerOf(member: StaffSummary): ReactNode {
  if (member.club !== null) {
    return member.club;
  }
  return member.job === null ? <span className="muted">{profileText.unemployed}</span> : null;
}

/** `employerOf` for a line of text: the club comes with its logo. */
function employerLine(member: StaffSummary): ReactNode {
  if (member.club === null) {
    return employerOf(member);
  }
  return (
    <WithPicture inline picture={<ClubLogo uid={member.clubUid} name={member.club} size={PICTURE_SIZE.textLogo} />}>
      {member.club}
    </WithPicture>
  );
}

/** The parts that are there, with a dot between them. */
function dotted(parts: ReactNode[]): ReactNode {
  return parts
    .filter((part) => part !== null && part !== undefined && part !== false && part !== "")
    .map((part, index) => (
      <Fragment key={index}>
        {index > 0 && " · "}
        {part}
      </Fragment>
    ));
}

interface StaffProfileProps {
  /** The row that was picked; its fields fill the header while the full profile loads. */
  member: StaffSummary;
  /** Changes when the game data is read again, so the profile is too. */
  version: number;
  onClose: () => void;
}

/** The profile of one member of staff. Mount it with `key={uid}` so a new person starts at the top. */
export function StaffProfile({ member, version, onClose }: StaffProfileProps) {
  const loaded = useProfileDetails<StaffDetails>("staff_details", member.uid, version);
  // The records the app keeps of the career: read by themselves, so that the profile does not wait for them.
  const progress = useProfileDetails<StaffProgress>("staff_progress", member.uid, version);
  const editing = useProfileEditing("staff", member.uid);
  const base = useId();
  // The page on show, the overview until another is picked. The next member opens on it rather than on the overview.
  const [tab, setTab] = useState<StaffTab>(lastTab);
  const select = (next: StaffTab) => {
    lastTab = next;
    setTab(next);
  };
  // What he is edited in is the overview, where the inputs are: the other page waits for the edit to be done.
  const locked = editing.stage !== "view";
  useEffect(() => {
    if (locked && tab !== "overview") {
      setTab("overview");
    }
  }, [locked, tab]);
  const shown = locked ? "overview" : tab;
  const panel = { id: `${base}-panel`, labelledBy: `${base}-${shown}` };
  const details = loaded?.details;
  const info: StaffSummary = details ?? member;
  const vitals = [info.dateOfBirth && <Born dateOfBirth={info.dateOfBirth} age={info.age} />, `${profileText.id} ${info.uid}`];

  return (
    <ProfileFrame
      picture={<PersonFace uid={info.uid} name={info.name} size={PICTURE_SIZE.face} />}
      name={info.name}
      fullName={info.fullName}
      badge={info.isHuman ? <HumanBadge /> : undefined}
      meta={dotted([
        info.job !== null && jobLabel(info.job),
        employerLine(info),
        // An input where it is shown while the member of staff is edited, like the abilities.
        info.nation && (
          <EditableValue field="nation">
            <WithPicture inline picture={<NationFlag uid={info.nationUid} />}>
              {info.nation}
            </WithPicture>
          </EditableValue>
        ),
      ])}
      vitals={vitals}
      currentAbility={info.currentAbility}
      potentialAbility={info.potentialAbility}
      abilityNote={progress?.details && <AbilityTrend progress={progress.details} onOpen={() => select("progress")} />}
      tabs={details && <StaffTabs tab={shown} base={base} locked={locked} onSelect={select} />}
      loaded={loaded}
      onClose={onClose}
      editing={editing}
      actions={
        // Only while the profile is read, not edited, and for someone who is not you: one with no club is signed, and
        // one with a club can be released.
        editing.editable &&
        editing.stage === "view" &&
        !info.isHuman && (
          <div className="move-actions">
            <MoveButton
              kind="staff"
              player={{ uid: info.uid, name: info.name, club: info.club, clubUid: info.clubUid, job: info.job }}
              contract={null}
              ready={details !== undefined}
            />
            {info.club !== null && info.job !== null && (
              <StaffRelease
                job={info.job}
                member={{ uid: info.uid, name: info.name, club: info.club, clubUid: info.clubUid }}
              />
            )}
          </div>
        )
      }
    >
      {details &&
        (shown === "progress" ? (
          <StaffProgressTab loaded={progress} panel={panel} />
        ) : (
          <StaffBody details={details} canChangeJob={editing.stage === "view" && !info.isHuman} />
        ))}
    </ProfileFrame>
  );
}

interface StaffTabsProps {
  tab: StaffTab;
  /** The start of the ids of the pages, which the panel they open names itself by (see `PanelIds`). */
  base: string;
  /** Whether the member of staff is being edited, which only the overview has room for. */
  locked: boolean;
  onSelect: (page: StaffTab) => void;
}

/**
 * The pages under the head of the profile, a shadcn Tabs list: Radix keeps the tab semantics, moves between them with
 * the arrow keys, Home and End, and keeps only the open one a Tab stop. The Development page is out of reach while he
 * is edited.
 */
function StaffTabs({ tab, base, locked, onSelect }: StaffTabsProps) {
  return (
    <Tabs value={tab} onValueChange={(value) => onSelect(readTab(value))} className="contents">
      <TabsList
        aria-label={staffProgressText.tabsLabel}
        className="profile-tabs staff-tabs mx-4 mt-3 h-9 w-fit shrink-0 justify-center rounded-lg bg-muted p-[3px] text-muted-foreground"
      >
        {PAGES.map((id) => {
          const unavailable = locked && id !== "overview";
          return (
            <TabsTrigger
              key={id}
              value={id}
              id={`${base}-${id}`}
              aria-controls={`${base}-panel`}
              className="h-[calc(100%-1px)] flex-1 gap-1.5 rounded-md border border-transparent px-4 py-1 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm"
              disabled={unavailable}
              title={unavailable ? progressText.lockedWhileEdited : undefined}
            >
              {TAB_LABELS[id]}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

interface StaffReleaseProps {
  /** The member of staff's job, as a contract code. */
  job: number;
  member: { uid: number; name: string; club: string; clubUid: number | null };
}

/**
 * Release, beside Transfer, for a member of staff whose job the editor gives and takes away: not the board, nor a job
 * it cannot name, whom the game keeps in another way. The dialog says why another cannot be released.
 */
function StaffRelease({ job, member }: StaffReleaseProps) {
  const [jobs, setJobs] = useState<number[] | null>(null);

  useEffect(() => {
    let alive = true;
    offeredStaffJobs().then(
      (codes) => alive && setJobs(codes),
      () => alive && setJobs([]),
    );
    return () => {
      alive = false;
    };
  }, []);

  return jobs?.includes(job) ? <ReleaseButton kind="staff" player={member} /> : null;
}

function StaffBody({ details, canChangeJob }: { details: StaffDetails; canChangeJob: boolean }) {
  return (
    <>
      <AttributeActions entity="staff" details={details} />

      <div className="profile-pair">
        <div className="profile-columns">
          <RatingGroup title={profileText.coaching} rows={attributeRows(details, COACHING)} />
          <div className="profile-stack">
            <RatingGroup title={profileText.mental} rows={attributeRows(details, MENTAL)} />
            <RatingGroup title={profileText.medical} rows={attributeRows(details, MEDICAL)} />
          </div>
          <RatingGroup title={profileText.knowledge} rows={attributeRows(details, KNOWLEDGE)} />
        </div>

        <div className="profile-split">
          <RatingGroup title={profileText.personality} rows={personalityRows(details.personality)} />
          <div className="profile-stack">
            {details.contract && (
              <ContractGroup uid={details.uid} contract={details.contract} canChangeJob={canChangeJob} />
            )}
            <section className="profile-group">
              <h3>{profileText.reputation}</h3>
              <ReputationBars reputation={details.reputation} />
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

function attributeRows(details: StaffDetails, keys: StaffAttributeKey[]): RatingRow[] {
  return keys.map((key) =>
    attributeRow(key, STAFF_ATTRIBUTE_LABELS[key], details.attributes[key], {
      scale: STORED_AS_SHOWN.has(key) ? 20 : 100,
    }),
  );
}

interface ContractGroupProps {
  uid: number;
  contract: StaffContract;
  /** Whether the job may be changed now: the profile is read, not edited, and it is not yours. */
  canChangeJob: boolean;
}

function ContractGroup({ uid, contract, canChangeJob }: ContractGroupProps) {
  return (
    <section className="profile-group">
      <h3>{profileText.contract}</h3>
      <dl className="stats">
        <Fact label={profileText.job}>{jobLabel(contract.job)}</Fact>
      </dl>
      {canChangeJob && <JobChange uid={uid} job={contract.job} />}
      <WageFact wage={contract.wage} />
      <ContractDates entity="staff" uid={uid} contract={contract} />
    </section>
  );
}

/**
 * Giving the member of staff another job at their club: a button, then a select of the jobs the editor gives and
 * Apply. Offered while the game can be written to, for a job the editor can take away; the game moves them between
 * the club's departments as the job needs, and the change log can undo it.
 */
function JobChange({ uid, job }: { uid: number; job: number }) {
  const { editable, onEdited } = useContext(EditorContext);
  const selectId = useId();
  const [jobs, setJobs] = useState<number[] | null>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(job);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    offeredStaffJobs().then(
      (codes) => alive && setJobs(codes),
      () => alive && setJobs([]),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (!editable || jobs === null || !jobs.includes(job)) {
    return null;
  }
  if (!open) {
    return (
      <button
        type="button"
        className="job-change"
        data-tip={profileText.changeJobTitle}
        onClick={() => {
          setPicked(job);
          setError(null);
          setOpen(true);
        }}
      >
        {profileText.changeJob}
      </button>
    );
  }
  const byName = [...jobs].sort((a, b) => jobLabel(a).localeCompare(jobLabel(b)));
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await changeStaffJob(uid, picked);
      setOpen(false);
      // The game has changed: the lists, the profile and the change log read it again.
      onEdited();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="job-change-form">
      <label htmlFor={selectId}>{profileText.newJob}</label>
      <SelectField
        id={selectId}
        value={String(picked)}
        disabled={busy}
        options={byName.map((code) => ({ value: String(code), label: jobLabel(code) }))}
        onChange={(next) => setPicked(Number(next))}
      />
      <button type="button" className="primary" disabled={busy || picked === job} onClick={() => void apply()}>
        {profileText.applyJob}
      </button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)}>
        {profileText.cancelJob}
      </button>
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
