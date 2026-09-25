// STUB — будет заменён реализацией мини-игры «Бластер-Пати».
import { stubGame } from './_stub';

export const blaster = stubGame({
  id: "blaster",
  name: "Бластер-Пати",
  icon: "🔫",
  mode: "elim",
  duration: 120,
  music: "battle",
  desc: "Стреляй пузырями и выбивай всех за край",
  rules: [
    "ЛКМ — выстрел пузырём",
    "Чем больше урон, тем дальше отлетаешь",
    "3 жизни"
  ]
});
