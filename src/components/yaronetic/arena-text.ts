import type { RunGame } from "@/lib/games/run";

type Text = { ru: string; en: string; kk: string };
const points: Text = { ru: "Очки", en: "Score", kk: "Ұпай" };
export const GAME_TEXT: Record<RunGame, { name: Text; help: Text; unit: Text }> = {
  snake: { name: { ru: "Змейка", en: "Snake", kk: "Жылан" }, unit: { ru: "Яблоки", en: "Apples", kk: "Алма" },
    help: { ru: "Собирайте яблоки и не задевайте стены и хвост. Свайп, стрелки или кнопки. Чем длиннее змейка, тем она быстрее.", en: "Eat apples, avoid the walls and the tail. Swipe, arrows or buttons. The longer the snake, the faster it goes.", kk: "Алма жинап, қабырға мен құйрыққа соғылмаңыз. Сырғыту, көрсеткі не түйме. Жылан ұзарған сайын жылдамдайды." } },
  mine: { name: { ru: "Сапёр", en: "Mines", kk: "Сапер" }, unit: { ru: "Открыто", en: "Opened", kk: "Ашылды" },
    help: { ru: "Откройте все клетки без мин. Первый ход безопасный, удержание ставит флажок.", en: "Open every cell without a mine. The first tap is safe; hold to put a flag.", kk: "Минасыз ұяшықтың бәрін ашыңыз. Алғашқы жүріс қауіпсіз, басып тұрсаңыз жалауша қойылады." } },
  tiles: { name: { ru: "2048 · Орбита", en: "2048 · Orbit", kk: "2048 · Орбита" }, unit: points,
    help: { ru: "Соединяйте одинаковые числа и дойдите до 2048. Свайп по полю или стрелки.", en: "Merge equal numbers and reach 2048. Swipe the board or use arrows.", kk: "Бірдей сандарды біріктіріп, 2048-ге жетіңіз. Алаңды сырғытыңыз не көрсеткіні басыңыз." } },
  garden: { name: { ru: "Звёздный сад", en: "Star Garden", kk: "Жұлдызды бақ" }, unit: points,
    help: { ru: "12 ходов. Меняйте соседние фишки свайпом или двумя нажатиями и собирайте ряды от трёх. Цепочки дороже.", en: "12 moves. Swap neighbours with a swipe or two taps to line up three or more. Chains are worth more.", kk: "12 жүріс. Көрші белгілерді сырғытып не екі рет басып ауыстырып, үштен көп қатар жинаңыз. Тізбек қымбатырақ." } },
  blocks: { name: { ru: "Орбитальные блоки", en: "Orbital Blocks", kk: "Орбита блоктары" }, unit: points,
    help: { ru: "Заполняйте ряды. Свайп в стороны двигает блок, вниз — сбрасывает, нажатие поворачивает.", en: "Fill the rows. Swipe sideways to move, down to drop, tap to rotate.", kk: "Қатарларды толтырыңыз. Жанға сырғыту жылжытады, төмен — тастайды, басу бұрады." } },
  slide: { name: { ru: "Пятнашки", en: "Fifteen Puzzle", kk: "Он бес" }, unit: points,
    help: { ru: "Расставьте числа от 1 до 15 по порядку. Меньше ходов — больше очков.", en: "Put 1 to 15 in order. Fewer moves, more points.", kk: "1-ден 15-ке дейінгі санды ретімен қойыңыз. Жүріс аз болса, ұпай көп." } },
};
