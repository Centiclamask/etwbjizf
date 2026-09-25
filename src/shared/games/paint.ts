// STUB — будет заменён реализацией мини-игры «Покрась Планету».
import { stubGame } from './_stub';

export const paint = stubGame({
  id: "paint",
  name: "Покрась Планету",
  icon: "🎨",
  mode: "ffa",
  duration: 75,
  music: "funk",
  desc: "Перекрась пол в свой цвет",
  rules: [
    "Пол под тобой красится в твой цвет",
    "Краскобомбы красят большой круг",
    "Больше клеток — победа"
  ]
});
