import type { AnnouncementKind } from "./announcement.js";

export const ANNOUNCEMENT_FORMATS = [
   { value: "SOLOS", label: "Solos" },
   { value: "DUOS", label: "Duos" },
   { value: "TEAM_VS_TEAM", label: "Team vs Team" },
] as const;

export type AnnouncementFormatValue =
   (typeof ANNOUNCEMENT_FORMATS)[number]["value"];

export interface AnnouncementKindMeta {
   kind: AnnouncementKind;
   label: string;
   description: string;
   when: string;
}

export const ANNOUNCEMENT_KIND_META: readonly AnnouncementKindMeta[] = [
   {
      kind: "CHALLENGE_CREATED",
      label: "Challenge created",
      description: "Posted when a host creates a new challenge.",
      when: "Immediately on creation (or after the created lead time).",
   },
   {
      kind: "TEAM_FORMATION_DONE",
      label: "Team formation done",
      description: "Posted once every participant has been placed on a team.",
      when: "When rosters are finalized for team formats.",
   },
   {
      kind: "CHALLENGE_STARTED",
      label: "Challenge started",
      description: "Posted when the event kicks off.",
      when: "At start time (or earlier with a negative offset).",
   },
   {
      kind: "CHALLENGE_ENDED",
      label: "Challenge ended",
      description: "Posted when the event concludes and results lock.",
      when: "At end time (or earlier with a negative offset).",
   },
   {
      kind: "ENROLLMENT_REMINDER",
      label: "Missing enrollment reminder",
      description:
         "Posted before kickoff to website users who haven't enrolled in the challenge.",
      when: "N hours before start (Platform Settings, default 12h).",
   },
];

export interface AnnouncementDefaultTemplate {
   title: string;
   body: string;
   color: string;
}

/**
 * Universal (format-independent) defaults. Used when no format-specific copy
 * exists and as the fallback copy in the admin editor.
 */
export const DEFAULT_ANNOUNCEMENT_TEMPLATES: Record<
   AnnouncementKind,
   AnnouncementDefaultTemplate
> = {
   CHALLENGE_CREATED: {
      title: "{CHALLENGE_NAME} ({FORMAT_LABEL})",
      body: `{PING_ROLE}

A new challenge is open for registration.

Format {FORMAT_SUMMARY} (e.g. Solo: individual weekly goals | Duos: balanced pairs scored by average hours | Team vs Team: balanced teams competing by total capped hours)

Schedule

Registration closes: {DEADLINE_TS}
Roster / matchup reveal: {FORMATION_TS}
Challenge window: {START_TS} to {END_TS}

Stakes

Reward: {REWARD_SUMMARY}
Punishment: {PUNISHMENT_SUMMARY}

How to join

Enroll on HoldMeToIt: {HMTI_URL} {FORM_OPTIONAL_LINE}
Post your weekly goals (and realistic numeric hour target) in {WEEKLY_TODO_CHANNEL}
Join our YPT group and set timezone to India (IST): {YPT_LINK}

React with ✅ once you're in.`,
      color: "#5865F2",
   },
   TEAM_FORMATION_DONE: {
      title: "{CHALLENGE_NAME} : Lineup Confirmed",
      body: `{PARTICIPANT_ROLE} {PING_ROLE}

Registration is closed and your lineup for {FORMAT_LABEL} is set:

{ROSTER_OR_TEAMS_BLOCK}

Quick pre-start checklist

Confirm you're enrolled on HoldMeToIt ({HMTI_URL}) and your target hours match the lineup above
Join the YPT group with timezone set to India (IST): {YPT_LINK}
{EMOJI_OR_NAME_STEP} (e.g. "Add your team emoji in front of your YPT username" / "Pick your duo name on the site" / "Optional: call out a 1v1 rival in #accountability-chat")
Post your weekly to-do list in {WEEKLY_TODO_CHANNEL}

{PUNISHMENT_PREVIEW_LINE}

Starts {START_TS}. React with ✅ once your setup is ready.`,
      color: "#57F287",
   },
   CHALLENGE_STARTED: {
      title: "{CHALLENGE_NAME} Is Live",
      body: `{PARTICIPANT_ROLE}

The {FORMAT_LABEL} challenge has started. Turn on your YPT timer when you begin studying and pause it during breaks.

Key rules

Max single session: {MAX_SESSION_HRS} hrs (take breaks; time past the cap won't count)
Max daily time: {MAX_DAILY_HRS} hrs
{FORMAT_SPECIFIC_RULE} (e.g. hour cap rule for teams, average scoring for duos, or minimum weekly hours for solos)
No yapping or chatting while your timer is running
Offline / manual logs need mod approval in {ACC_CHAT}
Daily check-in: update {DAILY_TODO_CHANNEL} and share your progress in {ACC_CHAT}
Sickness or emergencies: let a mod know early

Track everything live at {HMTI_URL}. Ends {END_TS}. Good luck.`,
      color: "#FEE75C",
   },
   CHALLENGE_ENDED: {
      title: "{CHALLENGE_NAME} Has Ended",
      body: `{PARTICIPANT_ROLE}

Time is up. Stop your YPT timers now.

Final steps

Update your weekly to-do list in {WEEKLY_TODO_CHANNEL}
Verify your HoldMeToIt hours match YPT ({HMTI_URL})
Need a correction? Post in {ACC_CHAT}: Day & date: YPT time -> HMTI time | reason (if extra/offline)

Results will go up once verification wraps.

{CHALLENGE_NAME} : Final Results

{PARTICIPANT_ROLE} {PING_ROLE}

That wraps up {CHALLENGE_NAME} ({FORMAT_LABEL}).

Winners {WINNERS_BLOCK}

Top 3 Performers

{TOP_1}
{TOP_2}
{TOP_3}

Rewards & stakes {RESULTS_STAKES_BLOCK}

Before you go

Check your Weekly Wrapped on {HMTI_URL}
Submit feedback on HoldMeToIt
Drop a reflection in {REFLECTION_THREAD}

Thanks to everyone who showed up. See you next round.`,
      color: "#ED4245",
   },
   ENROLLMENT_REMINDER: {
      title: "{MISSING_USERS_LIST}",
      body: "You aren't enrolled on HoldMeToIt yet. Join at {HMTI_URL} now so your hours actually count.",
      color: "#FEE75C",
   },
};

/**
 * Format-specific default copy. Formats without an entry fall back to the
 * shared default above.
 */
export const FORMAT_ANNOUNCEMENT_TEMPLATES: Partial<
   Record<
      AnnouncementKind,
      Partial<Record<AnnouncementFormatValue, { title: string; body: string }>>
   >
> = {
   CHALLENGE_CREATED: {
      SOLOS: {
         title: "{CHALLENGE_NAME} (Solo Challenge)",
         body: `{PING_ROLE}

It's Solo week. This round is you vs your own goals (plus optional 1v1 side rivalries if you want to call someone out in {ACC_CHAT}).

How it works

Post your weekly goals in {WEEKLY_TODO_CHANNEL}
Hit at least {MIN_WEEKLY_HRS}+ hours this week (numerical target on the site should match your goals)
Track everything on YPT and enroll on HoldMeToIt

Schedule

Registration closes: {DEADLINE_TS}
Runs: {START_TS} to {END_TS}

Rewards & stakes

Top 3 by study hours earn the {REWARD_ROLE} role
Miss your weekly to-do or finish below {MIN_WEEKLY_HRS} hrs, and you wear the punishment PFP until your list is done

Join before deadline

Enroll on HoldMeToIt: {HMTI_URL}
Join YPT group: {YPT_LINK}
Event link: {DISCORD_EVENT_LINK}
Set your YPT timezone to India (IST) so the final day counts cleanly

React with ✅ once you've registered.`,
      },
      DUOS: {
         title: "{CHALLENGE_NAME} (Duos Challenge)",
         body: `{PING_ROLE}

Duos week is open. You'll be paired with one accountability partner to compete against other duos.

How scoring works

Scores are based on each duo's average study time: (Partner A + Partner B) / 2
Using the average keeps matchups fair so one person doesn't carry the entire pair
Pairs are balanced by committed study hours (if you want a specific partner, mention it in {ACC_CHAT} before the deadline; we'll keep it in mind, not guaranteed)

Schedule

Registration closes: {DEADLINE_TS}
Pair reveal: {PAIR_REVEAL_TS}
Runs: {START_TS} to {END_TS} ({DURATION_DAYS} days)

Stakes {STAKES_LINE} (e.g. "No punishment PFP this round, chill accountability week." OR "Both partners share the punishment PFP if the duo misses its goals or falls short.")

To register

Fill out the form: {FORM_LINK} (use realistic numeric target hours)
Enroll on HoldMeToIt: {HMTI_URL}
Post your weekly to-do list (plus any timing notes for your partner) in {WEEKLY_TODO_CHANNEL}
Join YPT group and set timezone to India (IST): {YPT_LINK}

React with ✅ once you're registered.`,
      },
      TEAM_VS_TEAM: {
         title: "{CHALLENGE_NAME} : {TEAM_1_NAME} vs {TEAM_2_NAME}",
         body: `{PING_ROLE}

Registrations are open for this month's Team Battle. Participants will be split into balanced teams based on committed weekly study hours, and the teams compete over {DURATION_DAYS} days.

How it works

Submit realistic numeric target hours (your form answer must match HoldMeToIt)
Mods balance teams so both sides start with equal total weekly hours
Each team gets its own role, emoji, and private battle thread
Hour cap rule: once you hit your personal committed target, extra hours won't count toward the team total. Tiebreaker goes to the team with more completed goals

Schedule

Registration closes: {DEADLINE_TS} (no late entries after sorting, it breaks team balance)
Team reveal: {TEAM_REVEAL_TS}
Runs: {START_TS} to {END_TS}

Rewards & punishments

Winning team earns the {REWARD_ROLE} role
Victory cards in {GLORY_GARDEN} for Top 3 overall and Top 3 per team
Losing team + anyone who misses their personal target/to-do wears the punishment PFP for 7 days (Top 3 who completed their goals are exempt)

Attendance warning Disappearing without telling your team or mods isn't fair to everyone else. Ghosters will need to complete Solos/Duos first before joining future Team Battles. If life or sickness hits, tell a mod early.

Register now

Form: {FORM_LINK}
HoldMeToIt enrollment: {HMTI_URL}
Weekly to-do list: {WEEKLY_TODO_CHANNEL}
YPT group (set timezone to India (IST)): {YPT_LINK}
Event link: {DISCORD_EVENT_LINK}

React with ✅ once you've completed registration.`,
      },
   },
   TEAM_FORMATION_DONE: {
      SOLOS: {
         title: "{CHALLENGE_NAME} : Roster Locked",
         body: `{PING_ROLE}

Registration for the Solo Challenge is closed. Everyone below is locked in with the {PARTICIPANT_ROLE} role:

{PARTICIPANTS_LIST}

Before we start

Make sure you're enrolled on HoldMeToIt: {HMTI_URL}
Confirm your weekly to-do list is posted in {WEEKLY_TODO_CHANNEL}
Double-check YPT timezone is set to India (IST) and you're in the group: {YPT_LINK}
Want extra spice? Tag someone in {ACC_CHAT} for a friendly 1v1 challenge (completely optional)

Punishment PFP (attached below) Applies to anyone who misses their weekly to-do list or finishes under {MIN_WEEKLY_HRS} hrs.

Challenge starts {START_TS}. React with ✅ once your setup is ready.`,
      },
      DUOS: {
         title: "{CHALLENGE_NAME} : Your Duos Are Set",
         body: `{PARTICIPANT_ROLE} {PING_ROLE}

Pairs are finalized based on your committed target hours. Say hi to your partner:

{DUOS_LIST} (Example line: 1. @UserA (50h) & @UserB (46h) | Avg target: 48h)

(If running head-to-head brackets, group them under Match 1: Duo A vs Duo B.)

Do this right now

Pick a duo name together and update it on HoldMeToIt: {HMTI_URL}
Confirm both of you are enrolled on the website (missing enrollment means uncounted hours)
Check you're both in the YPT group with timezone set to India (IST): {YPT_LINK}
Share your study schedule or VC times with your partner so you actually know when to check in

Quick reminder on accountability One wasted day hits both of you. Check in on your partner, nudge them on YPT, and don't disappear without saying anything.

{PUNISHMENT_PREVIEW_LINE}

Challenge starts {START_TS}. React with ✅ once you've connected with your partner.`,
      },
      TEAM_VS_TEAM: {
         title: "{CHALLENGE_NAME} : Teams Are Live",
         body: `{PING_ROLE}

Sorting is done. Both teams are balanced by total committed weekly hours (roster table attached above).

{TEAM_1_EMOJI} {TEAM_1_NAME} ({TEAM_1_ROLE}) | {TEAM_1_COUNT} members | Total: {TEAM_1_TOTAL} hrs {TEAM_1_MEMBERS}

{TEAM_2_EMOJI} {TEAM_2_NAME} ({TEAM_2_ROLE}) | {TEAM_2_COUNT} members | Total: {TEAM_2_TOTAL} hrs {TEAM_2_MEMBERS}

(If running 3+ teams, add a matching block for each team.)

Checklist before kickoff

Add your team emoji ({TEAM_1_EMOJI} or {TEAM_2_EMOJI}) in front of your YPT username across all groups so hours are easy to verify
Confirm you're enrolled on HoldMeToIt: {HMTI_URL} (your target hours on the site must match the roster above)
Set YPT timezone to India (IST) and join {YPT_LINK}
Post your weekly to-do list in {WEEKLY_TODO_CHANNEL}
Check your private team thread and say hi

Punishment PFP (attached below) For the losing team and anyone who misses their committed hours or weekly to-do.

Kickoff is {START_TS}. React with ✅ when your YPT emoji, website entry, and weekly to-do are all set.`,
      },
   },
   CHALLENGE_STARTED: {
      SOLOS: {
         title: "{CHALLENGE_NAME} Is Live",
         body: `{PARTICIPANT_ROLE}

The Solo Challenge has officially started. Turn your YPT timer on when you sit down to work, and pause it when you take a break or step away.

Quick rules to keep in mind

Max single session: {MAX_SESSION_HRS} hrs (anything past that won't count, take breaks)
Max daily time: {MAX_DAILY_HRS} hrs
No chatting or yapping with your timer running
Offline / manual logs need mod approval with a valid reason in {ACC_CHAT}
Daily goal reminder: post your daily list in {DAILY_TODO_CHANNEL}

Links

Tracker: {HMTI_URL}
YPT group: {YPT_LINK}
Ends: {END_TS}

Good luck this week. Stay consistent and don't skip breaks.`,
      },
      DUOS: {
         title: "{CHALLENGE_NAME} Is Live",
         body: `{PARTICIPANT_ROLE}

Duos Battle has started. Turn on your YPT timer and let your partner know when you're locking in today.

Rules to keep it fair

Max single session: {MAX_SESSION_HRS} hrs (take breaks, anything past {MAX_SESSION_HRS} hrs won't count)
Max daily time: {MAX_DAILY_HRS} hrs
Pause your timer when yapping, on break, or AFK (if a partner breaks timer rules, the whole duo risks DQ)
Manual/offline hours require mod approval in {ACC_CHAT}
Daily progress: post what you worked on in {ACC_CHAT} before reset and keep {DAILY_TODO_CHANNEL} updated

How to win Duos week Share your daily plan with your buddy, nudge them on YPT if they go quiet, and jump in VC together when motivation dips.

Links

Tracker: {HMTI_URL}
YPT group: {YPT_LINK}
Ends: {END_TS}

Good luck to every pair.`,
      },
      TEAM_VS_TEAM: {
         title: "{CHALLENGE_NAME} Starts Now",
         body: `{TEAM_1_ROLE} {TEAM_2_ROLE}

The battle is live. Start your YPT timer when you sit down to work, and pause it immediately on breaks.

Rules reminder

Max session: {MAX_SESSION_HRS} hrs continuous (take breaks; extra time gets trimmed)
Max daily cap: {MAX_DAILY_HRS} hrs
Personal hour cap: hours past your committed weekly target won't count toward team totals
No yapping on timer: pause before chatting in VC, journals, or any server channel (report issues to mods)
Daily accountability: label your sessions clearly in YPT by subject, post your daily list in {DAILY_TODO_CHANNEL}, and drop your day summary in {ACC_CHAT} before reset:
Subject A - X hrs
Subject B - Y hrs
Total: Z hrs
Missing teammate on HoldMeToIt? Check your team roster right now and ping anyone not showing up on {HMTI_URL}
Sickness or emergencies: tell a mod right away so we can handle hours fairly
VC etiquette: if you're in a cam/ss VC, keep cam or screen share on while studying

Track live standings on {HMTI_URL}. Keep each other accountable, pace yourselves, and take care of your health. Good luck to both sides.`,
      },
   },
   CHALLENGE_ENDED: {
      SOLOS: {
         title: "{CHALLENGE_NAME} Has Ended",
         body: `{PARTICIPANT_ROLE}

Time is up. Stop your YPT timers now.

Final steps before results go up

Mark your completed items in {WEEKLY_TODO_CHANNEL}
Check your HoldMeToIt hours against YPT
If anything doesn't match, reply in {ACC_CHAT} using this format: Day & date: YPT time -> HMTI time | reason (if extra/offline)

Results will be posted once checks are done.

{CHALLENGE_NAME} : Final Results

{PARTICIPANT_ROLE} {PING_ROLE}

Another Solo week wrapped. Thanks to everyone who showed up and stuck with their goals.

Top 3 Performers

{TOP_1_USER} : {TOP_1_HRS}
{TOP_2_USER} : {TOP_2_HRS}
{TOP_3_USER} : {TOP_3_HRS}

You three earn the {REWARD_ROLE} role.

Punishment PFP If you missed your weekly to-do list or finished below {MIN_WEEKLY_HRS} hrs, switch to the attached PFP and keep it until your goals are done: {PUNISHMENT_LIST}

(Top 3 who completed their weekly goals are exempt.)

After the challenge

Check your Weekly Wrapped on {HMTI_URL}
Drop your feedback on HoldMeToIt (takes a minute, helps us tune the next round)
Optional reflection: {REFLECTION_THREAD}

Rest up, and see you in the next one.`,
      },
      DUOS: {
         title: "{CHALLENGE_NAME} Has Ended",
         body: `{PARTICIPANT_ROLE}

Time is up. Stop your YPT timers now.

Final check before results

Update your weekly to-do list in {WEEKLY_TODO_CHANNEL}
Verify both partners' hours on HoldMeToIt match YPT
If any time is missing or edited in YPT, post it in {ACC_CHAT}: Day & date: YPT time -> HMTI time | reason (if extra/offline)

Make sure your partner sees this too. Results go up once everyone is checked.

{CHALLENGE_NAME} : Final Results

{PARTICIPANT_ROLE} {PING_ROLE}

Duos Battle is officially wrapped. Thanks to every pair that showed up for each other this week.

Top 3 Duos (by average study time)

{DUO_1_NAME} ({DUO_1_MEMBERS}) : Average {DUO_1_AVG}
{DUO_2_NAME} ({DUO_2_MEMBERS}) : Average {DUO_2_AVG}
{DUO_3_NAME} ({DUO_3_MEMBERS}) : Average {DUO_3_AVG}

Top 3 Individual Performers

{MVP_1_USER} : {MVP_1_HRS}
{MVP_2_USER} : {MVP_2_HRS}
{MVP_3_USER} : {MVP_3_HRS}

Consistency shoutout {CONSISTENCY_SHOUTOUT} (e.g. "Zero missed daily targets: @UserA, @UserB")

Rewards & stakes {RESULTS_STAKES_BLOCK}

After the challenge

Check your Weekly Wrapped on {HMTI_URL}
Leave feedback on HoldMeToIt so we can keep improving pairings and rules
Share a quick reflection if you want: {REFLECTION_THREAD}

Good game, everyone.`,
      },
      TEAM_VS_TEAM: {
         title: "{CHALLENGE_NAME} Has Ended",
         body: `{TEAM_1_ROLE} {TEAM_2_ROLE}

Timers off. The battle is officially over.

Before results are locked

Update your weekly to-do list in {WEEKLY_TODO_CHANNEL}
Double-check your final hours on HoldMeToIt ({HMTI_URL}) against YPT
Spot a mismatch or need an approved edit? Send it in {ACC_CHAT} in this exact format: Day & date: YPT time -> HMTI time | reason (if extra/offline)
Note: hours beyond individual committed targets will be trimmed per the cap rule

Results and tiebreaker (if needed: most completed goals) go up once verification is done.

{CHALLENGE_NAME} : Final Results

{TEAM_1_ROLE} {TEAM_2_ROLE} {PING_ROLE}

After {DURATION_DAYS} days of grinding, the final scores are locked.

Winning Team: {WINNER_EMOJI} {WINNER_NAME}

{WINNER_EMOJI} {WINNER_NAME}: {WINNER_TOTAL}
{RUNNER_UP_EMOJI} {RUNNER_UP_NAME}: {RUNNER_UP_TOTAL}
Winning margin: {MARGIN}

Top 3 Overall

{OVERALL_1}
{OVERALL_2}
{OVERALL_3}

Top 3 : {TEAM_1_EMOJI} {TEAM_1_NAME}

{T1_TOP_1}
{T1_TOP_2}
{T1_TOP_3}

Top 3 : {TEAM_2_EMOJI} {TEAM_2_NAME}

{T2_TOP_1}
{T2_TOP_2}
{T2_TOP_3}

Roles & victory cards

{WINNER_ROLE} gets the {REWARD_ROLE} role
All Top 3 lists above get victory cards in {GLORY_GARDEN} (card info request will follow from mods)

Punishment PFP (7 days, attached below)

Losing team: {LOSER_ROLE}
Incomplete weekly hours/goals from the winning team: {INCOMPLETE_LIST}
Exemption: Top 3 players who finished their weekly goals do not have to wear the punishment PFP

Wrap-up checklist

Team battle threads are now open to everyone, go see how both sides fought
Check your Weekly Wrapped on {HMTI_URL}
Fill out the mandatory feedback form on HoldMeToIt
Drop your reflection in {REFLECTION_THREAD}
{MOVIE_NIGHT_LINE} (remove if no post-battle watch party)

Good game, everyone. Appreciate the effort both teams put in.`,
      },
   },
};

export function getAnnouncementKindMeta(
   kind: AnnouncementKind
): AnnouncementKindMeta {
   return ANNOUNCEMENT_KIND_META.find((entry) => entry.kind === kind)!;
}

/**
 * Resolves the built-in default copy for a kind and optional format.
 */
export function getDefaultAnnouncementTemplate(
   kind: AnnouncementKind,
   format?: AnnouncementFormatValue | null
): AnnouncementDefaultTemplate {
   const shared = DEFAULT_ANNOUNCEMENT_TEMPLATES[kind];
   const override = format
      ? FORMAT_ANNOUNCEMENT_TEMPLATES[kind]?.[format]
      : undefined;
   return override ? { ...shared, ...override } : shared;
}
