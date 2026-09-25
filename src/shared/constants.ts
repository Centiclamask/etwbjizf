export const PROTOCOL_VERSION = 1;
export const TICK_HZ = 30;
export const SNAP_HZ = 20;
export const CLIENT_SEND_HZ = 20;
export const INTERP_DELAY_MS = 110;

export const PHASE_MS = {
  vote: 12000,
  intro: 6500,
  countdown: 3000,
  results: 7500,
  podium: 15000,
  hubAutostart: 30000,
};

export const PLACE_POINTS = [12, 9, 7, 5, 4, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1];
export const TEAM_COLORS = ['#FF2BD6', '#19F0FF', '#B6FF3B', '#FFD23F'];
export const TEAM_NAMES = ['Маджента', 'Циан', 'Лайм', 'Золото'];
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const MAX_PLAYERS = 16;
export const MAX_NAME = 16;

export const BOT_NAMES = [
  'Бот Борис', 'Кибер-Катя', 'Железный Жора', 'Плюх-9000', 'Нейро-Нина', 'Робо-Рома', 'Микросхема Маша', 'Пиксель Петя',
  'Глюк Гоша', 'Байт Белла', 'Чип Чипыч', 'Дроид Даша', 'Транзистор Тоня', 'Лагов Лёва', 'Вайфай Валера', 'Кэш Ксюша',
];

export const XP_FOR_LEVEL = (level: number) => 100 + 50 * (level - 1);

export const EMOTES = ['wave', 'dance', 'laugh', 'cry', 'flip', 'spin', 'sit', 'heart', 'angry', 'clap', 'sleep'];
export const EMOTE_NAMES: Record<string, string> = {
  wave: 'Привет', dance: 'Танец', laugh: 'Смех', cry: 'Плач', flip: 'Сальто', spin: 'Юла', sit: 'Сесть', heart: 'Сердечки',
  angry: 'Злость', clap: 'Аплодисменты', sleep: 'Сон',
};
export const EMOTE_ICONS: Record<string, string> = {
  wave: '👋', dance: '💃', laugh: '😂', cry: '😭', flip: '🤸', spin: '🌀', sit: '🧘', heart: '💖', angry: '😡', clap: '👏', sleep: '😴',
};
export const SOUNDBOARD = ['sb_airhorn', 'sb_rimshot', 'sb_trombone', 'sb_kazoo', 'sb_quack', 'sb_laugh', 'sb_boo', 'sb_wow', 'sb_drumroll', 'sb_bruh', 'sb_cricket', 'sb_applause'];
export const MUSIC_TRACKS = ['menu', 'hub', 'race', 'battle', 'tension', 'funk', 'disco', 'finale', 'podium'];
