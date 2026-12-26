// 1.27 (owner's wish): a ranked reward title ("SEASON 21 WARRIOR"), styled like Rocket League's season titles:
// bold capitals with a glow, each rank in its own colour (Warrior icy blue, Possessed blood red, Ascended
// gold, Kami! shimmering sakura pink). Always drawn on something dark, like a player banner in the game.
import { rankStyle } from '../lib/rankStyle';
import { TITLE_COLORS, type PlayerTitle } from '../lib/titles';

/** Just the title text. */
export function TitleText({ level, text }: { level: number; text: string }) {
  return (
    <span className={`ptitle ${rankStyle() === 'rl' ? 'pt-rl pt-rl-' : 'pt-'}${level}`} style={{ ['--tc' as any]: TITLE_COLORS[level] }}>
      {text}
    </span>
  );
}

/** A player banner: your name with the title under it (`big`: the one on the "New item" screen). */
export function TitlePlate({ title, name, big }: { title: PlayerTitle; name?: string; big?: boolean }) {
  return (
    <div className={`title-plate ${big ? 'big' : ''}`} style={{ ['--tc' as any]: TITLE_COLORS[title.level] }}>
      {name !== undefined && <div className="title-plate-name">{name}</div>}
      <TitleText level={title.level} text={title.text} />
    </div>
  );
}
