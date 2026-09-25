// STUB — будет заменён реализацией мини-игры «Царь Горы».
import { stubGame } from './_stub';

export const koth = stubGame({
  id: "koth",
  name: "Царь Горы",
  icon: "👑",
  mode: "ffa",
  duration: 90,
  music: "battle",
  desc: "Удерживай светящуюся зону в одиночку",
  rules: [
    "Стой в зоне один — получай очки",
    "Двое в зоне — счёт замирает",
    "Зона перемещается"
  ]
});
