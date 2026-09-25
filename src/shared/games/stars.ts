// STUB — будет заменён реализацией мини-игры «Звездопад».
import { stubGame } from './_stub';

export const stars = stubGame({
  id: "stars",
  name: "Звездопад",
  icon: "⭐",
  mode: "ffa",
  duration: 90,
  music: "hub",
  desc: "Собирай падающие звёзды и отбирай чужие",
  rules: [
    "Лови падающие звёзды",
    "Получил толчок — теряешь половину",
    "Больше звёзд — победа"
  ]
});
