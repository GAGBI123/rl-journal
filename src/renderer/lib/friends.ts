// 1.32: who a private match was played against, and the score with each friend.
// A private match keeps the ids of the friends played against (`friendIds`: missing = not chosen yet) and
// the players on the other team (`opponents`). Choosing a friend for a game with one opponent remembers that
// player, so their next games are filled in by themselves. Records are worked out from the matches, plus
// `extraWins` / `extraLosses` the user counts by hand for games the app didn't log.
import type { LbFound } from '../../shared/leaderboard';
import type { AppData, Friend, LocalPlayer, MatchRecord, OtherPlayer } from '../../shared/model';
import { FRIEND_NAME_MAX } from '../../shared/model';
import { playlistInfo } from '../../shared/playlists';
import { uid } from './format';

/** Private and third-party matches: the ones an opponent can be chosen for. */
export function isPrivateMatch(m: Pick<MatchRecord, 'playlistId'>): boolean {
  return playlistInfo(m.playlistId).kind === 'private';
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A platform id that really names a player (bots and local players have an empty one, "Unknown|0|0"). */
export function realId(id: string | undefined): string | undefined {
  const [platform, user] = (id ?? '').split('|');
  return id && platform && user && user !== '0' && platform.toLowerCase() !== 'unknown' ? id : undefined;
}

export function friendById(data: AppData, id: string): Friend | undefined {
  return data.friends?.find((f) => f.id === id);
}

/** The friend a player in a game is, if that player was linked before. */
export function friendForPlayer(data: AppData, p: LocalPlayer): Friend | undefined {
  const id = realId(p.primaryId);
  return id ? data.friends?.find((f) => f.primaryIds.some((x) => same(x, id))) : undefined;
}

/** The friends among these players (undefined when none is known: the user can still choose). */
export function knownFriendIds(data: AppData, players: LocalPlayer[]): string[] | undefined {
  const ids = [...new Set(players.map((p) => friendForPlayer(data, p)?.id).filter((x): x is string => !!x))];
  return ids.length ? ids : undefined;
}

/** Add a friend, or get the one that already has this name. null for an empty name. */
export function addFriend(data: AppData, name: string): Friend | null {
  const clean = name.trim().slice(0, FRIEND_NAME_MAX);
  if (!clean) return null;
  const friends = (data.friends ??= []);
  const known = friends.find((f) => same(f.name, clean));
  if (known) return known;
  const friend: Friend = { id: uid(), name: clean, primaryIds: [], createdAt: new Date().toISOString() };
  friends.push(friend);
  return friend;
}

/** false when the name is empty or another friend already has it. */
export function renameFriend(data: AppData, id: string, name: string): boolean {
  const clean = name.trim().slice(0, FRIEND_NAME_MAX);
  const friend = friendById(data, id);
  if (!friend || !clean || data.friends?.some((f) => f.id !== id && same(f.name, clean))) return false;
  friend.name = clean;
  return true;
}

/** Take a friend off the list. Their games stay in the journal, without an opponent. */
export function deleteFriend(data: AppData, id: string) {
  data.friends = (data.friends ?? []).filter((f) => f.id !== id);
  const s = data.settings.friendSession;
  if (s) setFriendSession(data, s.friendIds, s.date);
  for (const m of data.matches) {
    if (!m.friendIds?.includes(id)) continue;
    m.friendIds = m.friendIds.filter((x) => x !== id);
    if (!m.friendIds.length) delete m.friendIds;
  }
}

// ---- 1.44 (owner's wish): friends are RL Journal players, recognized on every Rocket League account they connected.

/** Everyone else in a game, as far as it was saved (private matches since 1.32, the rest since 1.44). */
export function otherPlayers(m: MatchRecord): OtherPlayer[] {
  return [...(m.opponents ?? []), ...(m.others ?? [])];
}

/** The accounts seen in these games, newest first. */
export function seenAccounts(matches: MatchRecord[], max = 5000): string[] {
  const out = new Map<string, string>();
  for (let i = matches.length - 1; i >= 0 && out.size < max; i--) {
    for (const p of otherPlayers(matches[i])) {
      const id = realId(p.primaryId);
      if (id) out.set(id.trim().toLowerCase(), id);
    }
  }
  return [...out.values()];
}

/** Take in who these accounts belong to (`asked` = all accounts that were looked up). */
export function applyRecognized(data: AppData, asked: string[], found: LbFound[]) {
  const gone = new Set(asked.map((a) => a.toLowerCase()));
  const players = (data.rljPlayers ?? []).map((p) => ({ ...p, accounts: p.accounts.filter((a) => !gone.has(a.toLowerCase())) }));
  for (const f of found) {
    let p = players.find((x) => x.id === f.id);
    if (!p) players.push((p = { id: f.id, name: f.name, accounts: [] }));
    // A friend you didn't rename follows their new name.
    const friend = data.friends?.find((x) => x.playerId === f.id);
    if (friend && friend.name === p.name) friend.name = f.name.slice(0, FRIEND_NAME_MAX);
    p.name = f.name;
    if (!p.accounts.some((a) => same(a, f.account))) p.accounts.push(f.account);
  }
  data.rljPlayers = players.filter((p) => p.accounts.length);
  if (!data.rljPlayers.length) delete data.rljPlayers;
  for (const p of data.rljPlayers ?? []) {
    // A friend from before 1.44 whose player turns out to be on RL Journal is connected by itself.
    const friend =
      data.friends?.find((x) => x.playerId === p.id) ?? data.friends?.find((x) => !x.playerId && x.primaryIds.some((a) => p.accounts.some((b) => same(a, b))));
    if (friend) connectFriend(data, friend.id, p);
  }
}

/** Make a friend this RL Journal player. false when another friend already is. */
export function connectFriend(data: AppData, friendId: string, player: { id: string; name: string }): boolean {
  const friend = friendById(data, friendId);
  if (!friend || data.friends?.some((f) => f.playerId === player.id && f !== friend)) return false;
  friend.playerId = player.id;
  for (const a of data.rljPlayers?.find((p) => p.id === player.id)?.accounts ?? []) {
    if (!friend.primaryIds.some((x) => same(x, a))) linkPlayer(data, friend, a);
  }
  return true;
}

/** Add an RL Journal player as a friend (one added by the same name before 1.44 is connected instead). */
export function addPlayer(data: AppData, player: { id: string; name: string }): Friend {
  const friends = (data.friends ??= []);
  let friend = friends.find((f) => f.playerId === player.id) ?? friends.find((f) => !f.playerId && same(f.name, player.name));
  if (!friend) {
    friend = { id: uid(), name: player.name.slice(0, FRIEND_NAME_MAX), primaryIds: [], createdAt: new Date().toISOString() };
    friends.push(friend);
  }
  connectFriend(data, friend.id, player);
  return friend;
}

export interface GameTogether {
  match: MatchRecord;
  /** On your team (else against you). */
  mate: boolean;
}

/** Every game with somebody, on any of these accounts, newest first. */
export function gamesTogether(data: AppData, accounts: string[], friendId?: string): GameTogether[] {
  const ids = new Set(accounts.map((a) => a.trim().toLowerCase()));
  const out: GameTogether[] = [];
  for (const match of data.matches) {
    const p = otherPlayers(match).find((x) => x.primaryId && ids.has(x.primaryId.trim().toLowerCase())) as OtherPlayer | undefined;
    if (p || (friendId && match.friendIds?.includes(friendId))) out.push({ match, mate: !!p?.mate });
  }
  return out.sort((a, b) => Date.parse(b.match.at) - Date.parse(a.match.at));
}

/** RL Journal players from your games who aren't friends yet, most games first. */
export function playersToAdd(data: AppData): { id: string; name: string; games: number }[] {
  return (data.rljPlayers ?? [])
    .filter((p) => !data.friends?.some((f) => f.playerId === p.id))
    .map((p) => ({ id: p.id, name: p.name, games: gamesTogether(data, p.accounts).length }))
    .filter((p) => p.games)
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

/** The RL Journal player (or friend) behind a player in a game. */
export function knownPlayer(data: AppData, p: LocalPlayer): { name: string; friend?: Friend; playerId?: string } | undefined {
  const friend = friendForPlayer(data, p);
  if (friend) return { name: friend.name, friend, playerId: friend.playerId };
  const id = realId(p.primaryId);
  const player = id ? data.rljPlayers?.find((x) => x.accounts.some((a) => same(a, id))) : undefined;
  return player && { name: player.name, playerId: player.id };
}

/** "with Sam", "vs Alex" or "with Sam, vs Alex": friends and RL Journal players in a game ('' = nobody known). */
export function playedText(data: AppData, m: MatchRecord): string {
  const names = (mate: boolean) => {
    const list = otherPlayers(m).filter((p) => !!p.mate === mate);
    const known = list.map((p) => knownPlayer(data, p)).filter((k) => k && !(k.friend && m.friendIds?.includes(k.friend.id)));
    return [...new Set(known.map((k) => k!.name))].join(' & ');
  };
  const [mates, against] = [names(true), names(false)];
  return [mates && `with ${mates}`, against && `vs ${against}`].filter(Boolean).join(', ');
}

/** Remember that this player is this friend, and fill in their games nobody was chosen for yet. */
function linkPlayer(data: AppData, friend: Friend, primaryId: string) {
  for (const f of data.friends ?? []) f.primaryIds = f.primaryIds.filter((x) => !same(x, primaryId));
  friend.primaryIds.push(primaryId);
  for (const m of data.matches) {
    if (m.friendIds || !isPrivateMatch(m)) continue;
    const ids = knownFriendIds(data, m.opponents ?? []);
    if (ids) m.friendIds = ids;
  }
}

/**
 * Set who a private match was played against ([] = nobody on the list). In a game with one opponent,
 * that player is remembered as the friend. Returns false if it isn't a private match.
 */
export function setMatchFriends(data: AppData, matchId: string, friendIds: string[]): boolean {
  const m = data.matches.find((x) => x.id === matchId);
  if (!m || !isPrivateMatch(m)) return false;
  const friends = [...new Set(friendIds)].map((id) => friendById(data, id)).filter((f): f is Friend => !!f);
  m.friendIds = friends.map((f) => f.id);
  const only = m.opponents?.length === 1 ? realId(m.opponents[0].primaryId) : undefined;
  if (only && friends.length === 1) linkPlayer(data, friends[0], only);
  return true;
}

/** The other private matches of the same day nobody was chosen for yet. */
export function restOfDay(data: AppData, match: MatchRecord): MatchRecord[] {
  return matchesWithoutFriend(data).filter((m) => m.dayId === match.dayId && m.id !== match.id);
}

/**
 * 1.33: the same friends for this match and the rest of that day's private matches without one. Only the
 * player of this match is remembered: the others could be somebody else.
 */
export function setDayFriends(data: AppData, matchId: string, friendIds: string[]): boolean {
  const m = data.matches.find((x) => x.id === matchId);
  const rest = m ? restOfDay(data, m) : [];
  if (!m || !setMatchFriends(data, matchId, friendIds)) return false;
  for (const x of rest) x.friendIds = [...m.friendIds!];
  return true;
}

/** 1.33: from now on, private matches of this day are against these friends ([] = stop). */
export function setFriendSession(data: AppData, friendIds: string[], date: string) {
  const ids = [...new Set(friendIds)].filter((id) => friendById(data, id));
  if (ids.length) data.settings.friendSession = { friendIds: ids, date };
  else delete data.settings.friendSession;
}

/** The friends being played against on that day ([] when none was set, or it was for another day). */
export function sessionFriends(data: AppData, date: string): string[] {
  const s = data.settings.friendSession;
  return s && s.date === date ? s.friendIds.filter((id) => friendById(data, id)) : [];
}

/**
 * Who a new private match was against: the session's friends, unless somebody else is recognized in the
 * game. undefined when it isn't known.
 */
export function newMatchFriends(data: AppData, opponents: LocalPlayer[], date: string): string[] | undefined {
  const known = knownFriendIds(data, opponents);
  const session = sessionFriends(data, date);
  if (session.length && (known ?? []).every((id) => session.includes(id))) return session;
  return known;
}

/** Won or lost, also when wins and losses aren't tracked for the journal (then from the score). */
export function matchOutcome(m: MatchRecord): 'win' | 'loss' | 'unknown' {
  if (m.result !== 'unknown') return m.result;
  if (m.leftEarly) return 'loss';
  if (m.teamScore === undefined || m.opponentScore === undefined || m.teamScore === m.opponentScore) return 'unknown';
  return m.teamScore > m.opponentScore ? 'win' : 'loss';
}

export interface FriendRecord {
  friend: Friend;
  /** Games against them, newest first. */
  matches: MatchRecord[];
  /** Wins and losses, the ones counted by hand included. */
  wins: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  /** Logged games in a row with the same result, up to the latest one. */
  streak?: { result: 'win' | 'loss'; count: number };
  /** 1.44: every game with them on any account: with them, against them, private or online. */
  all: GameTogether[];
  /** As teammates, and against each other online. */
  mates: { games: number; wins: number; losses: number };
  online: { games: number; wins: number; losses: number };
}

function tally(list: MatchRecord[]) {
  const results = list.map(matchOutcome);
  return { games: list.length, wins: results.filter((r) => r === 'win').length, losses: results.filter((r) => r === 'loss').length };
}

export function friendRecord(data: AppData, friend: Friend): FriendRecord {
  const all = gamesTogether(data, friend.primaryIds, friend.id);
  const matches = all.map((g) => g.match).filter((m) => m.friendIds?.includes(friend.id));
  const out: FriendRecord = { friend, matches, wins: friend.extraWins ?? 0, losses: friend.extraLosses ?? 0, goalsFor: 0, goalsAgainst: 0, all, mates: tally(all.filter((g) => g.mate).map((g) => g.match)), online: tally(all.filter((g) => !g.mate && !isPrivateMatch(g.match)).map((g) => g.match)) };
  let running = true;
  for (const m of matches) {
    const result = matchOutcome(m);
    if (result === 'win') out.wins++;
    if (result === 'loss') out.losses++;
    out.goalsFor += m.teamScore ?? 0;
    out.goalsAgainst += m.opponentScore ?? 0;
    if (result === 'unknown' || !running) continue;
    if (!out.streak) out.streak = { result, count: 1 };
    else if (out.streak.result === result) out.streak.count++;
    else running = false;
  }
  return out;
}

/** Every friend's record: most games first, then by name. */
export function friendRecords(data: AppData): FriendRecord[] {
  return (data.friends ?? [])
    .map((f) => friendRecord(data, f))
    .sort((a, b) => b.all.length - a.all.length || b.wins + b.losses - (a.wins + a.losses) || a.friend.name.localeCompare(b.friend.name));
}

/** Private matches nobody was chosen for yet, newest first. */
export function matchesWithoutFriend(data: AppData): MatchRecord[] {
  return data.matches.filter((m) => isPrivateMatch(m) && !m.friendIds).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** Add or take off a win / loss counted by hand (never below 0). */
export function countByHand(data: AppData, id: string, what: 'win' | 'loss', by: 1 | -1) {
  const f = friendById(data, id);
  if (!f) return;
  const key = what === 'win' ? 'extraWins' : 'extraLosses';
  const n = Math.max(0, (f[key] ?? 0) + by);
  if (n) f[key] = n;
  else delete f[key];
}

/** "vs Sam" / "vs Sam & Alex", or '' when nobody was chosen. */
export function versusText(data: AppData, friendIds: string[] | undefined): string {
  const names = (friendIds ?? []).map((id) => friendById(data, id)?.name).filter(Boolean);
  return names.length ? `vs ${names.join(' & ')}` : '';
}
