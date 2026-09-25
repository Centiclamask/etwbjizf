// STUB — будет заменён реализацией мини-игры «Метеоритный Дождь».
import { stubGame } from './_stub';

export const meteor = stubGame({
  id: "meteor",
  name: "Метеоритный Дождь",
  icon: "☄️",
  mode: "elim",
  duration: 100,
  music: "battle",
  desc: "Уворачивайся от метеоритов и лазеров",
  rules: [
    "Красный круг — сюда упадёт метеорит",
    "Перепрыгивай лазер",
    "Последний выживший побеждает"
  ]
});
