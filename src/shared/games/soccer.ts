// STUB — будет заменён реализацией мини-игры «Галакти-Бол».
import { stubGame } from './_stub';

export const soccer = stubGame({
  id: "soccer",
  name: "Галакти-Бол",
  icon: "⚽",
  mode: "teams",
  duration: 120,
  music: "funk",
  desc: "Забей огромный мяч в ворота соперника",
  rules: [
    "Толчок рядом с мячом — удар",
    "Две команды",
    "Больше голов — победа"
  ]
});
