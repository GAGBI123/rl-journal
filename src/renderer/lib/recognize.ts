// 1.44: asks the leaderboard which players in your games use RL Journal (only once you're connected yourself).
import type { AppNotification } from '../../shared/model';
import { useStore } from '../store';
import { applyRecognized, playedText, seenAccounts } from './friends';
import { notify } from './sync';

/** Looks these accounts up; all accounts in the journal without a list. */
export async function recognize(accounts = seenAccounts(useStore.getState().data.matches)) {
  if (!accounts.length || !useStore.getState().leaderboard.share) return;
  const found = await window.rlj.leaderboardRecognize(accounts);
  if (!found || (!found.length && !useStore.getState().data.rljPlayers)) return;
  useStore.getState().mutate((d) => applyRecognized(d, accounts, found));
}

/** After a game: who was in it. Gives a notification when that wasn't known when it was logged. */
export async function recognizeMatch(matchId: string): Promise<AppNotification | undefined> {
  const text = () => {
    const { data } = useStore.getState();
    const m = data.matches.find((x) => x.id === matchId);
    return m ? { m, played: playedText(data, m), friends: m.friendIds?.length ?? 0 } : undefined;
  };
  const before = text();
  if (!before) return undefined;
  await recognize(seenAccounts([before.m]));
  const after = text();
  if (!after?.played || after.played === before.played) return undefined;
  let note: AppNotification | undefined;
  useStore.getState().mutate((d) => {
    note = notify(d, { kind: 'info', title: `You played ${after.played}`, body: 'They use RL Journal NewPath too. See your games together, or add them, on the Friends page.', page: 'friends' });
  });
  return note;
}
