// STUB — будет заменён реализацией мини-игры «Космо-Зомби».
import { stubGame } from './_stub';

export const zombie = stubGame({
  id: "zombie",
  name: "Космо-Зомби",
  icon: "🧟",
  mode: "ffa",
  duration: 90,
  music: "tension",
  desc: "Выживи или заразишь всех",
  rules: [
    "Зомби заражают касанием",
    "Выжившие в конце получают бонус",
    "Зомби получают очки за заражения"
  ]
});
