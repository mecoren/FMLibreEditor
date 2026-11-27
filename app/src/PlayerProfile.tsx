import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AbilityRadar } from "./AbilityRadar";
import { AtHisBest } from "./AtHisBest";
import { AttributeActions } from "./AttributeActions";
import { ClauseList } from "./ClauseList";
import { CompareToggle } from "./Comparison";
import { Button } from "./components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { EditableValue, EditInput } from "./EditControls";
import { call } from "./api";
import { keepPlaying } from "./editing";
import { FavoriteButton } from "./FavoriteButton";
import { describeError, formatDate, formatNumber, formatMoney } from "./format";
import { GrowthButton } from "./GrowthButton";
import {
  ATTRIBUTE_LABELS,
  editText,
  nameCities,
  playerPagesText,
  profileText,
  progressText,
  type AttributeKey,
} from "./labels";
import { MedicalGroup } from "./MedicalGroup";
import { MoveButton } from "./MoveDialog";
import { ClubLogo, NationFlag, PersonFace, PICTURE_SIZE, WithPicture } from "./Picture";
import { PlayerAboutPage, PlayerCareerPage, PlayerMilestonesPage } from "./PlayerPages";
import { FEET, GOALKEEPING, HIDDEN, isGoalkeeper, MENTAL, PHYSICAL, TECHNICAL } from "./playerAttributes";
import { PositionFreeze, PositionPitch, PositionRatings } from "./PositionPitch";
import { PermanentDialog } from "./PermanentDialog";
import { AbilityTrend, changeTitle, ProgressTab } from "./PlayerProgress";
import { attributeChanges, DEFAULT_RANGE, referenceOf, type Change } from "./progress";
import { RecallDialog } from "./RecallDialog";
import { RenameButton } from "./NamesDialog";
import { ReleaseButton } from "./ReleaseDialog";
import { TemplateActions } from "./TemplateActions";
import { TiesGroup } from "./TiesGroup";
import {
  attributeRow,
  Born,
  ContractDates,
  Fact,
  LOWER_IS_BETTER,
  personalityRows,
  ProfileFrame,
  RatingGroup,
  ReputationBars,
  useProfileDetails,
  WageFact,
  type PanelIds,
  type RatingRow,
} from "./ProfileParts";
import type {
  ApplyReport,
  City,
  Concern,
  Contract,
  FmDate,
  FutureTransfer,
  LoanDetails,
  PlayerDetails,
  PlayerProgress,
  PlayerSummary,
} from "./types";
import { ComparisonContext, type Comparison } from "./useComparison";
import { FavoritesContext } from "./useFavorites";
import { EditorContext, useEditableField, useEditSession, useProfileEditing } from "./useProfileEditing";

/**
 * The pages of a profile under its head: what the editor reads of him, how he developed (see `PlayerProgress`), his
 * profile as FM prints it, and his seasons and milestones, which the editor does not read yet (see `PlayerPages`).
 */
export type PlayerTab = "overview" | "progress" | "about" | "career" | "milestones";

const PAGES: readonly PlayerTab[] = ["overview", "progress", "about", "career", "milestones"];

/**
 * What each page is called in the list of them. The overview keeps the name the pages give it, since the profile FM
 * prints is the "Profile" page; the Development page is the name the app gives the records of a career.
 */
const TAB_LABELS: Record<PlayerTab, string> = {
  overview: playerPagesText.tabs.overview,
  progress: progressText.tabs.progress,
  about: playerPagesText.tabs.about,
  career: playerPagesText.tabs.career,
  milestones: playerPagesText.tabs.milestones,
};

/** A page by the value a tab carries; a value that names none is the overview. */
const readTab = (value: string): PlayerTab =>
  value === "progress" || value === "about" || value === "career" || value === "milestones" ? value : "overview";

/** The page the profile last shown was on: the next player opens on it too, as the next club does on a club's tab. */
let lastTab: PlayerTab = "overview";

interface PlayerProfileProps {
  /** The row that was picked; its fields fill the header while the full profile loads. */
  player: PlayerSummary;
  /** Changes when the game data is read again, so the profile is too. */
  version: number;
  onClose: () => void;
  /**
   * The players picked for a comparison: the header has the button that adds this player to it, or takes them out.
   * None outside the connected app.
   */
  comparison: Comparison | null;
  /** A dialog over the window instead of a panel beside the player list (see `PlayerDialog`). */
  modal?: boolean;
  /** A page of its own over the list that named him (see `PlayerPage`). */
  page?: boolean;
}

/**
 * The profile of a player named in a club's squad, as a dialog over the window: the squad stays as it was behind it,
 * and closing it goes back there. It offers what the profile in the player list does, and its Compare adds to the
 * comparison that list's tray shows.
 */
export function PlayerDialog({ player, version, onClose }: Omit<PlayerProfileProps, "comparison" | "modal" | "page">) {
  const comparison = useContext(ComparisonContext);
  return createPortal(
    // A click beside the dialog does nothing, and keeps focus where it is, as for the other dialogs.
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
        }
      }}
    >
      <PlayerProfile
        key={player.uid}
        player={player}
        version={version}
        onClose={onClose}
        comparison={comparison}
        modal
      />
    </div>,
    document.body,
  );
}

/**
 * The profile of a player named in a list (the players list, a table of the Scouting tab), as a page of its own over
 * that list: the back button at the left of its head returns to the list, which is still behind it with its search,
 * rows and scroll, and Escape goes back too. Its Compare adds to the comparison the players list's tray shows.
 */
export function PlayerPage({ player, version, onClose }: Omit<PlayerProfileProps, "comparison" | "modal" | "page">) {
  const comparison = useContext(ComparisonContext);
  // The control that opened the page gets focus back when it is closed: a click gives a button focus in the app's
  // browsers, and Enter always does. The page's own back button takes focus meanwhile (see `PlayerProfile`).
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => {
    // Layout effects run before passive ones, so this reads the opener before the page's back button takes focus (see
    // `PlayerProfile`).
    opener.current = document.activeElement;
    return () => {
      const element = opener.current;
      if (element instanceof HTMLElement && element.isConnected) {
        element.focus();
      }
    };
  }, []);
  return (
    <PlayerProfile
      key={player.uid}
      player={player}
      version={version}
      onClose={onClose}
      comparison={comparison}
      page
    />
  );
}

/** The profile of one player. Mount it with `key={uid}` so a new player starts at the top. */
export function PlayerProfile({ player, version, onClose, comparison, modal, page }: PlayerProfileProps) {
  const loaded = useProfileDetails<PlayerDetails>("player_details", player.uid, version);
  // The records the app keeps of the career: read by themselves, so that the profile does not wait for them.
  const progress = useProfileDetails<PlayerProgress>("player_progress", player.uid, version);
  // The marks the user made; null outside the connected app, which has none to change.
  const favorites = useContext(FavoritesContext);
  const editing = useProfileEditing("player", player.uid);
  const base = useId();
  // The page on show, the overview until another is picked. The next player opens on it rather than on the overview,
  // as a club's tab does: a player is opened from a table, a page of a squad and the marks of the Me page.
  const [tab, setTab] = useState<PlayerTab>(lastTab);
  const select = (next: PlayerTab) => {
    lastTab = next;
    setTab(next);
  };
  // What he is edited in is the overview, where the inputs are: the other pages wait for the edit to be done, as a
  // club's Squad tab does.
  const locked = editing.stage !== "view";
  useEffect(() => {
    if (locked && tab !== "overview") {
      setTab("overview");
    }
  }, [locked, tab]);
  const shown = locked ? "overview" : tab;
  const panel: PanelIds = { id: `${base}-panel`, labelledBy: `${base}-${shown}` };
  const details = loaded?.details;
  const info = details ?? player;
  // A page starts with focus on the way back: the keyboard is where the page begins, and Tab goes on into the profile.
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (page) {
      back.current?.focus();
    }
  }, [page]);
  // The birth date and the height, like the nationality above them and the abilities, are inputs where they are shown
  // while the player is edited.
  const vitals = [
    info.dateOfBirth && <Born dateOfBirth={info.dateOfBirth} age={info.age} />,
    details && details.heightCm > 0 && <Height cm={details.heightCm} />,
    details && <BirthCity city={details.birthCity} />,
    `${profileText.uid} ${info.uid}`,
  ];

  return (
    <ProfileFrame
      back={
        // The way back to the list, at the left of the head: asking first where the profile is being edited (see the
        // close button of the frame, which a page leaves out).
        page ? (
          <Button
            ref={back}
            type="button"
            variant="ghost"
            size="icon-sm"
            className="icon-button profile-back"
            onClick={() => editing.guardClose(onClose)}
            aria-label={profileText.back}
            title={profileText.back}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M11.5 4.5 6 10l5.5 5.5" />
            </svg>
          </Button>
        ) : undefined
      }
      picture={<PersonFace uid={info.uid} name={info.name} size={PICTURE_SIZE.face} />}
      name={info.name}
      fullName={info.fullName}
      meta={
        <>
          {info.club === null ? (
            <span className="muted">{profileText.freeAgent}</span>
          ) : (
            <WithPicture inline picture={<ClubLogo uid={info.clubUid} name={info.club} size={PICTURE_SIZE.textLogo} />}>
              {info.club}
            </WithPicture>
          )}
          {info.nation && (
            <>
              {" · "}
              <EditableValue field="nation">
                <WithPicture inline picture={<NationFlag uid={info.nationUid} />}>
                  {info.nation}
                </WithPicture>
              </EditableValue>
            </>
          )}
        </>
      }
      vitals={vitals}
      currentAbility={info.currentAbility}
      potentialAbility={info.potentialAbility}
      abilityNote={progress?.details && <AbilityTrend progress={progress.details} onOpen={() => select("progress")} />}
      tabs={details && <PlayerTabs tab={shown} base={base} locked={locked} onSelect={select} />}
      loaded={loaded}
      onClose={onClose}
      editing={editing}
      modal={modal}
      page={page}
      actions={
        <>
          {/* Only while the profile is read, not edited. The Transfer dialog starts from his contract, so its button
              waits for the details; for a free agent it signs him for a club. Release is for a player with a club. */}
          {editing.editable && editing.stage === "view" && (
            <div className="move-actions">
              <MoveButton
                player={{ uid: info.uid, name: info.name, club: info.club, clubUid: info.clubUid }}
                contract={details?.contract ?? null}
                ready={details !== undefined}
              />
              {info.club !== null && (
                <ReleaseButton player={{ uid: info.uid, name: info.name, club: info.club, clubUid: info.clubUid }} />
              )}
              <RenameButton player={{ uid: info.uid, name: info.name }} />
            </div>
          )}
          {favorites && <FavoriteButton favorites={favorites} uid={info.uid} name={info.name} />}
          <GrowthButton uid={info.uid} name={info.name} />
          {comparison && <CompareToggle comparison={comparison} player={{ uid: info.uid, name: info.name }} />}
        </>
      }
    >
      {/* The radar takes room: a page or a dialog has it, the panel beside the list, whose rows matter more, has not. */}
      {details &&
        (shown === "progress" ? (
          <ProgressTab loaded={progress} panel={panel} />
        ) : shown === "about" ? (
          <PlayerAboutPage details={details} panel={panel} />
        ) : shown === "career" ? (
          <PlayerCareerPage panel={panel} />
        ) : shown === "milestones" ? (
          <PlayerMilestonesPage panel={panel} />
        ) : (
          <ProfileBody details={details} progress={progress?.details} panel={panel} radar={page || modal} />
        ))}
    </ProfileFrame>
  );
}

interface PlayerTabsProps {
  tab: PlayerTab;
  /** The start of the ids of the pages, which the panel they open names itself by (see `PanelIds`). */
  base: string;
  /** Whether the player is being edited, which only the overview has room for. */
  locked: boolean;
  onSelect: (page: PlayerTab) => void;
}

/**
 * The pages under the head of the profile, a shadcn Tabs list: Radix keeps the tab semantics, moves between them with
 * the arrow keys, Home and End, and keeps only the open one a Tab stop, as in any tab list. The pages other than the
 * overview are out of reach while he is edited.
 */
function PlayerTabs({ tab, base, locked, onSelect }: PlayerTabsProps) {
  return (
    <Tabs value={tab} onValueChange={(value) => onSelect(readTab(value))} className="contents">
      <TabsList
        aria-label={playerPagesText.tabsLabel}
        className="profile-tabs player-tabs mx-4 mt-3 h-9 w-fit shrink-0 justify-center rounded-lg bg-muted p-[3px] text-muted-foreground"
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
              // The Development page says the edit is what keeps him from it; the pages the editor does not read say
              // they are locked.
              title={unavailable ? (id === "progress" ? progressText.lockedWhileEdited : playerPagesText.locked) : undefined}
            >
              {TAB_LABELS[id]}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

interface ProfileBodyProps {
  details: PlayerDetails;
  /** The records of him, once read: the attributes that moved over the last year get an arrow. */
  progress: PlayerProgress | undefined;
  panel: PanelIds;
  /** Whether the radar has room: a page or a dialog has it, the panel beside the list has not. */
  radar?: boolean;
}

function ProfileBody({ details, progress, panel, radar }: ProfileBodyProps) {
  const goalkeeper = isGoalkeeper(details);
  // The template fills the inputs in, so it is only there while the profile is edited; the attribute actions, only
  // while it is read.
  const editing = useEditSession() !== null;
  const moved = progress ? attributeChanges(progress, referenceOf(progress, DEFAULT_RANGE)) : NO_CHANGES;
  const attributeRows = (shown: PlayerDetails, keys: readonly AttributeKey[]) => rowsOf(shown, keys, moved);
  return (
    <div className="profile-overview" role="tabpanel" id={panel.id} aria-labelledby={panel.labelledBy}>
      {editing && <TemplateActions details={details} />}
      <AttributeActions entity="player" details={details} />
      {/* The actions of the squad tab's Team at its best, for him alone, while the profile is read. */}
      <AtHisBest details={details} />

      <div className="profile-pair">
        <div className="profile-columns">
          {goalkeeper ? (
            <RatingGroup title={profileText.goalkeeping} rows={attributeRows(details, GOALKEEPING)} />
          ) : (
            <RatingGroup title={profileText.technical} rows={attributeRows(details, TECHNICAL)} />
          )}
          <RatingGroup title={profileText.mental} rows={attributeRows(details, MENTAL)} />
          <RatingGroup title={profileText.physical} rows={attributeRows(details, PHYSICAL)} />
        </div>

        <div className="profile-columns">
          <div className="profile-stack">
            <RatingGroup title={profileText.hidden} rows={attributeRows(details, HIDDEN)} />
            <RatingGroup title={profileText.feet} rows={attributeRows(details, FEET)} />
          </div>
          <RatingGroup title={profileText.personality} rows={personalityRows(details.personality)} />
          {/* Beside the pitch, and of its size: what he is read by at the position he plays there. */}
          <div className="profile-stack">
            {radar && (
              <section className="profile-group profile-radar">
                <h3>{profileText.radar}</h3>
                <AbilityRadar player={details} />
              </section>
            )}
            <section className="profile-group">
              <h3>{profileText.positions}</h3>
              <PositionPitch ratings={details.positionRatings}>
                <PositionFreeze details={details} />
              </PositionPitch>
            </section>
          </div>
        </div>
      </div>

      <PositionRatings ratings={details.positionRatings} />

      <MedicalGroup details={details} />

      <TraitsGroup traits={details.traits} />

      {details.contract && <ContractGroup details={details} contract={details.contract} />}
      <CareerGroup details={details} />
      <TiesGroup details={details} />
    </div>
  );
}

/**
 * "Born in Istanbul" in the header, after the day: the city is picked from the cities the players of the save were born
 * in while he is edited (see `EditInput`), and a player the game made without one says none.
 */
function BirthCity({ city }: { city: City | null }) {
  // His city is named before the whole list of them is read, which the picker that replaces it does: the picker then
  // opens on the name the profile shows, and the list of changes names the city a change leaves. Naming only fills a
  // cache the picker and the change log read, so it is done ahead of them rather than after.
  useMemo(() => {
    if (city !== null) {
      nameCities([city]);
    }
  }, [city]);
  return (
    <>
      {playerPagesText.about.cityOfBirth}{" "}
      <EditableValue field="city_of_birth">
        {city === null ? (
          profileText.none
        ) : (
          <WithPicture inline picture={<NationFlag uid={city.nationUid} />}>
            {city.name}
          </WithPicture>
        )}
      </EditableValue>
    </>
  );
}

const NO_CHANGES: ReadonlyMap<string, Change> = new Map();

/** "178 cm" in the header; the number is an input while the player is edited. */
function Height({ cm }: { cm: number }) {
  if (!useEditableField("height")) {
    return profileText.height(cm);
  }
  return (
    <span className="edit-with-unit">
      <EditInput field="height" />
      {profileText.heightUnit}
    </span>
  );
}

/** The rows of the attributes `keys`; one that moved (see `attributeChanges`) gets an arrow that says from what. */
function rowsOf(details: PlayerDetails, keys: readonly AttributeKey[], moved: ReadonlyMap<string, Change>): RatingRow[] {
  return keys.map((key) => {
    const lowerIsBetter = LOWER_IS_BETTER.has(key);
    const row = attributeRow(key, ATTRIBUTE_LABELS[key], details.attributes[key], { lowerIsBetter });
    const change = moved.get(key);
    // Only while the profile shows what the record ends with: not a value edited since.
    if (!change || change.to !== row.value) {
      return row;
    }
    const up = change.to > change.from;
    return { ...row, trend: { up, good: up !== lowerIsBetter, title: changeTitle(change) } };
  });
}

/**
 * The wage, squad status and number, whether he is on the transfer and the loan list, and the dates. While he is
 * edited each value is an input where it is shown, a list a checkbox.
 */
function ContractGroup({ details, contract }: { details: PlayerDetails; contract: Contract }) {
  const uid = details.uid;
  const yesNo = (on: boolean) => (on ? editText.yes : editText.no);
  return (
    <section className="profile-group">
      <h3>{profileText.contract}</h3>
      <div className="profile-split">
        <div>
          <WageFact wage={contract.wage} />
          <dl className="stats">
            {contract.contractType !== null && (
              <Fact label={profileText.contractType}>{profileText.contractTypeName(contract.contractType)}</Fact>
            )}
            <Fact label={profileText.squadStatus}>
              <EditableValue field="contract.squad_status">
                {profileText.squadStatusName(contract.squadStatus)}
              </EditableValue>
            </Fact>
            <Fact label={profileText.squadNumber}>
              <EditableValue field="contract.squad_number">{contract.squadNumber ?? profileText.none}</EditableValue>
            </Fact>
            <Fact label={profileText.transferListed}>
              <EditableValue field="contract.transfer_listed" inFact>
                {yesNo(contract.transferListed)}
              </EditableValue>
            </Fact>
            <Fact label={profileText.loanListed}>
              <EditableValue field="contract.loan_listed" inFact>
                {yesNo(contract.loanListed)}
              </EditableValue>
            </Fact>
            <Fact label={profileText.loyaltyBonus}>
              <EditableValue field="contract.loyalty_bonus">{formatMoney(contract.loyaltyBonus)}</EditableValue>
            </Fact>
            <Fact label={profileText.happiness} title={profileText.moodTitle}>
              <EditableValue field="contract.happiness">{formatNumber(contract.happiness)}</EditableValue>
            </Fact>
            <Fact label={profileText.playingTimeHappiness} title={profileText.moodTitle}>
              <EditableValue field="contract.playing_time_happiness">
                {formatNumber(contract.playingTimeHappiness)}
              </EditableValue>
            </Fact>
          </dl>
        </div>
        <ContractDates entity="player" uid={uid} contract={contract} />
      </div>
      {details.loan && <LoanFacts uid={uid} name={details.name} loan={details.loan} contract={contract} />}
      {details.futureTransfer && <FutureTransferFacts transfer={details.futureTransfer} />}
      <ClauseList
        uid={uid}
        name={details.name}
        clauses={contract.clauses}
        room={details.clauseRoom}
        signed={contract.signed}
      />
      <ConcernList uid={uid} concerns={contract.concerns} />
    </section>
  );
}

/**
 * Where a player is on loan, from his loan contract, and the buttons that end it. Recall opens a dialog that says what
 * the recall does and asks first (see `RecallDialog`): today becomes the last day of the loan, and the game brings him
 * back to his club when the day is over. Make permanent opens one that keeps him where he plays, under contract with
 * that club (see `PermanentDialog`). Once the loan ends today the Recall button gives way to a status saying his return
 * is pending; a loan whose end has passed while he is still away gets a warning and the button again. The end date is
 * an input while he is edited.
 */
function LoanFacts({ uid, name, loan, contract }: { uid: number; name: string; loan: LoanDetails; contract: Contract }) {
  const { editable, onEdited } = useContext(EditorContext);
  // The dialog that is up, if any.
  const [asking, setAsking] = useState<"recall" | "permanent" | null>(null);
  const recallButton = useRef<HTMLButtonElement>(null);
  const permanentButton = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef<"recall" | "permanent" | null>(null);

  // Once a dialog is gone, focus goes back to the button that opened it, while there is one: after a recall the
  // status takes its place, and after Make permanent the loan is gone with both buttons.
  useEffect(() => {
    if (wasAsking.current !== null && asking === null) {
      (wasAsking.current === "recall" ? recallButton : permanentButton).current?.focus();
    }
    wasAsking.current = asking;
  }, [asking]);

  const club = (clubUid: number | null, name: string | null) =>
    name === null ? (
      profileText.none
    ) : (
      <WithPicture inline picture={clubUid !== null && <ClubLogo uid={clubUid} name={name} size={PICTURE_SIZE.textLogo} />}>
        {name}
      </WithPicture>
    );
  const date = (value: FmDate | null) => formatDate(value) || profileText.none;
  const yesNo = (on: boolean) => (on ? editText.yes : editText.no);
  // An amount of nothing is no fee, as none is.
  const fee = (pounds: number | null) => (pounds !== null && pounds > 0 ? formatMoney(pounds) : profileText.none);
  const terms = loan.terms;

  return (
    <div className="clauses loan">
      <div className="injuries-head">
        <h4>{profileText.loan}</h4>
        <div className="loan-actions">
          {loan.ends === "today" ? (
            <span className="tag loan loan-status" role="status" data-tip={profileText.pendingTitle(loan.parent ?? "")}>
              {loan.recalled ? profileText.recalledWaiting : profileText.endsTodayWaiting}
            </span>
          ) : (
            <button
              ref={recallButton}
              type="button"
              className="heal-toggle recall-toggle"
              aria-haspopup="dialog"
              disabled={!editable}
              data-tip={profileText.recallTitle}
              onClick={() => setAsking("recall")}
            >
              {loan.ends === "passed" ? profileText.recallAgain : profileText.recall}
            </button>
          )}
          <button
            ref={permanentButton}
            type="button"
            className="heal-toggle permanent-toggle"
            aria-haspopup="dialog"
            disabled={!editable}
            data-tip={profileText.makePermanentTitle}
            onClick={() => setAsking("permanent")}
          >
            {profileText.makePermanent}
          </button>
        </div>
      </div>
      <dl className="stats">
        <Fact label={profileText.loanAt}>{club(loan.clubUid, loan.club)}</Fact>
        <Fact label={profileText.loanParent}>{club(loan.parentUid, loan.parent)}</Fact>
        <Fact label={profileText.loanFrom}>{date(loan.from)}</Fact>
        <Fact label={profileText.loanUntil}>
          <EditableValue field="loan.expires">{date(loan.until)}</EditableValue>
        </Fact>
        <Fact label={profileText.loanNumber}>{loan.squadNumber ?? profileText.none}</Fact>
        {terms !== null && (
          <>
            <Fact label={profileText.loanCanRecall} title={profileText.loanCanRecallTitle}>
              {yesNo(terms.canBeRecalled)}
            </Fact>
            <Fact label={profileText.loanCanTerminate}>{yesNo(terms.canBeTerminated)}</Fact>
            <Fact label={profileText.loanCupMatches}>{yesNo(terms.cupMatches)}</Fact>
            <Fact label={profileText.loanAgainstClub}>{yesNo(terms.againstOwnClub)}</Fact>
            <Fact label={profileText.loanOptionFee} title={profileText.loanOptionFeeTitle}>
              <EditableValue field="loan.option_fee">{fee(terms.optionFee)}</EditableValue>
            </Fact>
            <Fact label={profileText.loanMonthlyFee} title={profileText.loanMonthlyFeeTitle}>
              {fee(terms.monthlyFee)}
            </Fact>
            <Fact label={profileText.loanUnusedFee} title={profileText.loanUnusedFeeTitle}>
              {fee(terms.unusedFee)}
            </Fact>
          </>
        )}
      </dl>
      {loan.ends === "passed" && (
        <div className="banner move-error" role="alert">
          {profileText.endPassed(date(loan.until))}
        </div>
      )}
      {asking === "recall" && (
        <RecallDialog uid={uid} name={name} loan={loan} onRecalled={onEdited} onClose={() => setAsking(null)} />
      )}
      {asking === "permanent" && (
        <PermanentDialog
          uid={uid}
          name={name}
          loan={loan}
          contract={contract}
          onDone={onEdited}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}

/**
 * The transfer he has agreed for a later day: the club he joins, the day the game moves him and what he agreed there.
 * The day and the wage are inputs while he is edited; the game makes the move when the day comes (see
 * `future_transfer.rs`). The editor neither agrees such a transfer nor takes one away.
 */
function FutureTransferFacts({ transfer }: { transfer: FutureTransfer }) {
  const club =
    transfer.club === null ? (
      profileText.none
    ) : (
      <WithPicture
        inline
        picture={
          transfer.clubUid !== null && (
            <ClubLogo uid={transfer.clubUid} name={transfer.club} size={PICTURE_SIZE.textLogo} />
          )
        }
      >
        {transfer.club}
      </WithPicture>
    );
  const date = (value: FmDate | null) => formatDate(value) || profileText.none;
  // An amount of nothing is no fee, as none is.
  const money = (pounds: number | null) => (pounds !== null && pounds > 0 ? formatMoney(pounds) : profileText.none);

  return (
    <div className="clauses future-transfer">
      <div className="injuries-head">
        <h4 title={profileText.futureTransferTitle}>{profileText.futureTransfer}</h4>
      </div>
      <dl className="stats">
        <Fact label={profileText.futureTransferAt}>{club}</Fact>
        <Fact label={profileText.futureTransferOn}>
          <EditableValue field="future_transfer.starts">{date(transfer.starts)}</EditableValue>
        </Fact>
        <Fact label={profileText.futureTransferWage}>
          <EditableValue field="future_transfer.wage">{money(transfer.wage)}</EditableValue>
        </Fact>
        <Fact label={profileText.futureTransferFee}>{money(transfer.fee)}</Fact>
        <Fact label={profileText.futureTransferUntil}>{date(transfer.expires)}</Fact>
      </dl>
    </div>
  );
}

/**
 * The reasons to be unhappy that last, in the game's words, naming the teammate a reason is held about, and the
 * button that removes them all (FMRTE's "Remove all"): the count of the player's list goes to none, and an undo in
 * Changes lists them again. The reasons his teammates hold about him the game then ends itself, as the button says.
 */
function ConcernList({ uid, concerns }: { uid: number; concerns: Concern[] }) {
  const { editable, onEdited } = useContext(EditorContext);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lasting = concerns.filter((concern) => concern.ended === null);

  useEffect(() => {
    setRemoving(false);
  }, [concerns]);

  const remove = async () => {
    if (removing) {
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      const report = await call<ApplyReport>("apply_edits", {
        entity: "player",
        uid,
        edits: [{ field: "contract.unhappiness", value: 0 }],
      });
      if (report.failed.length > 0) {
        throw report.failed[0].error;
      }
      onEdited();
    } catch (e) {
      setError(describeError(e));
      setRemoving(false);
    }
  };

  return (
    <div className="clauses">
      <div className="injuries-head">
        <h4>{profileText.unhappiness}</h4>
        {lasting.length > 0 && (
          <button
            type="button"
            className="heal-toggle"
            disabled={!editable}
            aria-disabled={removing || undefined}
            data-tip={`${profileText.removeUnhappinessTitle}\n${profileText.removeUnhappinessFollows}`}
            onClick={() => void remove()}
          >
            {removing ? profileText.removingUnhappiness : profileText.removeUnhappiness}
          </button>
        )}
      </div>
      {lasting.length === 0 ? (
        <p className="note">{profileText.noUnhappiness}</p>
      ) : (
        <dl className="stats">
          {lasting.map((concern, i) => {
            const reason = profileText.concernMotive(concern);
            return (
              <Fact key={i} label={reason}>
                {[
                  profileText.concernKind(concern.kind),
                  concern.started && profileText.concernSince(formatDate(concern.started)),
                  // The teammate, when the sentence does not name him already.
                  concern.about && !reason.includes(concern.about.name) && profileText.concernAbout(concern.about.name),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Fact>
            );
          })}
        </dl>
      )}
      {error && <p className="banner">{error}</p>}
    </div>
  );
}

/** The bits a player's traits are kept in: `trait.0` to `trait.63`. FMRTE's list names the first 62. */
const TRAIT_BITS = Array.from({ length: 64 }, (_, bit) => bit);

/**
 * His traits (preferred moves) by name; while he is edited, a checkbox for each, which writes its bit of the mask.
 */
function TraitsGroup({ traits }: { traits: number[] }) {
  const editing = useEditableField("trait.0");
  return (
    <section className="profile-group">
      <h3>{profileText.traits}</h3>
      {editing ? (
        <div className="tags traits-edit">
          {TRAIT_BITS.map((bit) => (
            <EditInput key={bit} field={`trait.${bit}`} />
          ))}
        </div>
      ) : traits.length === 0 ? (
        <p className="note">{profileText.noTraits}</p>
      ) : (
        <div className="tags">
          {traits.map((bit) => (
            <span key={bit} className="tag">
              {profileText.traitName(bit)}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** International record, reputation and asking price, and the retirement the game plans for the player. */
function CareerGroup({ details }: { details: PlayerDetails }) {
  const { international, reputation, askingPrice } = details;
  return (
    <section className="profile-group">
      <h3>{profileText.career}</h3>
      <div className="profile-split">
        <dl className="stats">
          <Fact label={profileText.internationalCaps}>
            <EditableValue field="international.caps">{international.caps}</EditableValue>
          </Fact>
          <Fact label={profileText.internationalGoals}>
            <EditableValue field="international.goals">{international.goals}</EditableValue>
          </Fact>
          <Fact label={profileText.u21Caps}>
            <EditableValue field="international.u21_caps">{international.u21Caps}</EditableValue>
          </Fact>
          <Fact label={profileText.u21Goals}>
            <EditableValue field="international.u21_goals">{international.u21Goals}</EditableValue>
          </Fact>
          <Fact label={profileText.askingPrice}>
            <EditableValue field="asking_price">
              {askingPrice === null ? profileText.notSet : formatMoney(askingPrice)}
            </EditableValue>
          </Fact>
        </dl>
        <div>
          <h4>{profileText.reputation}</h4>
          <ReputationBars reputation={reputation} />
        </div>
      </div>
      {details.retirementKnown && <RetirementPlan uid={details.uid} retires={details.retires} />}
    </section>
  );
}

/**
 * The date the game plans the player to retire on, with the button that keeps him playing: his plan comes out of the
 * game's, and he gets the trait to play on as long as possible. Like healing, it asks no question; Changes undoes it.
 */
function RetirementPlan({ uid, retires }: { uid: number; retires: FmDate | null }) {
  const { editable, readOnlyNote, onEdited } = useContext(EditorContext);
  const [keeping, setKeeping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The button stays busy until the profile has read the game again.
  useEffect(() => {
    setKeeping(false);
  }, [retires]);

  const keep = async () => {
    if (keeping) {
      return;
    }
    setKeeping(true);
    setError(null);
    try {
      await keepPlaying(uid);
      onEdited();
    } catch (e) {
      setError(describeError(e));
      setKeeping(false);
    }
  };

  return (
    <div className="clauses">
      <div className="injuries-head">
        <h4>{profileText.retirement}</h4>
        {retires !== null && (
          <button
            type="button"
            className="heal-toggle"
            disabled={!editable}
            aria-disabled={keeping || undefined}
            aria-busy={keeping || undefined}
            data-tip={editable ? profileText.keepPlayingTitle : readOnlyNote}
            onClick={() => void keep()}
          >
            {keeping ? profileText.keepingPlaying : profileText.keepPlaying}
          </button>
        )}
      </div>
      {retires === null ? (
        <p className="note">{profileText.noRetirement}</p>
      ) : (
        <dl className="stats">
          <Fact label={profileText.retires}>{formatDate(retires)}</Fact>
        </dl>
      )}
      {error && <p className="banner">{error}</p>}
    </div>
  );
}
