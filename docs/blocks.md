# Blocks and panel (design)

Status: agreed direction, details may still change.

## Principles

- **One level ("Konstruktor")** – no beginner/advanced modes.
- **Hardware is named by its port** – `M1`, `IR 1`, `dotyk`. No part naming
  wizard.
- **Kid language:** direction as "↻ obrót w prawo / ↺ obrót w lewo" (clockwise / counter-clockwise, seen from the motor shaft – to confirm on the robot), power in %, time in seconds
  (fractions allowed: `0.4 s`), sensors as yes/no questions.
- **Hidden safety:** every `aż` (until) block has an invisible time limit
  (default 5 s); a stopped program stops all motors.
- **Events instead of polling loops:** the compiler turns `kiedy [IR 1]
  zobaczy coś` into a listening thread.

## Blocks

| Category | Blocks |
|---|---|
| Events | `kiedy start` · `kiedy [IR 1] zobaczy coś / przestanie widzieć` · `kiedy dotyk naciśnięty / puszczony` · panel events (below) · `kiedy dostanę wiadomość [..]` |
| Motors | `silnik [M1] [↻ w prawo/↺ w lewo] [50] %` (starts, does not wait) · `silnik [M1] [↻ w prawo/↺ w lewo] [50] % przez [1] s` (waits) · `silnik [M1] [↻ w prawo/↺ w lewo] [50] % aż ⟨⟩` (waits) · `zatrzymaj [M1 / wszystkie]` |
| Sensors | `⟨[IR 1] widzi coś⟩` · `⟨dotyk naciśnięty⟩` · `(jasność [IR 1])` 0–100 · `(czas)` |
| Control | `czekaj [1] s` · `czekaj aż ⟨⟩` · `powtarzaj [10]` · `powtarzaj zawsze` · `powtarzaj aż ⟨⟩` · `jeżeli / inaczej` · `zatrzymaj program` |
| Numbers & logic | `+ − × ÷`, comparisons, `i / lub / nie`, `losowa od [1] do [6]`, rounding |
| Variables & lists | `ustaw / zmień o`; lists: add, item n, length |
| Sound | `zagraj dźwięk [1]` · `zatrzymaj dźwięk` |
| Messages | `wyślij wiadomość [..]` |
| My blocks | user functions with parameters |

Several motors at the same time: start them with the non-waiting block, then
`czekaj`, then `zatrzymaj`:

```
silnik [M1] ↻ obrót w prawo 50 %
silnik [M2] ↻ obrót w prawo 50 %
czekaj 1 s
zatrzymaj [wszystkie]
```

IR threshold ("widzi coś"): sensible default; the **Czujniki** side panel
shows live readings and lets the user move the threshold or teach it
("widzi" / "nie widzi"). Stored in the project, used by the compiler.

## Panel widgets

The user builds the panel; every widget gets a number and an optional label.
The ESP serves the panel (phone: touch, computer: keyboard too).

| Widget | Kind | Events / blocks |
|---|---|---|
| Przycisk | input | `kiedy [przycisk] naciśnięty / puszczony` · `⟨[przycisk] wciśnięty⟩` · optional keyboard key |
| Przełącznik (checkbox) | input | `kiedy [przełącznik] zaznaczony / odznaczony` · `⟨[przełącznik] zaznaczony⟩` |
| Suwak | input | `kiedy [suwak] zmieni się` · `(wartość [suwak])` · min / max set in the designer |
| Pole liczbowe | input | `kiedy [pole] zmieni się` · `(wartość [pole])` |
| Lampka | output | `zapal / zgaś [lampka]` · `ustaw [lampka] na ⟨warunek⟩` |
| Wyświetlacz | output | `pokaż [liczba] na [wyświetlacz]` |

Output widgets can also be **linked directly to a sensor in the designer**
(e.g. lamp = "IR 1 widzi coś", display = "jasność IR 1") – no code needed;
the ESP updates them outside the VM. Handy for testing a build.

VM mapping: input widgets fire `panel <widget>` events with the value
(button / checkbox `1`/`0`, slider / number field the value); outputs use
`panel.set`.

Implementation (web): the designer is a 12×7 grid (tab "Panel"); widgets are
dragged to snap to cells and edited in the side form (label, key, min/max/step,
start value, sensor link, size). Button/checkbox events compile to a small
dispatcher per widget (`.on panel id`) that broadcasts internal
`_p{id}_on|off_n` messages, so releasing a button never interrupts the
"pressed" script. "Otwórz panel sterowania" opens the live panel next to the
simulator; it is the same renderer (`web/src/panel/view.ts`) the ESP will serve.

## Examples

Useless machine:

```
kiedy [IR 1] zobaczy coś
  silnik [M3] ↻ obrót w prawo 60 % przez 0.4 s
  silnik [M1] ↻ obrót w prawo 70 % aż ⟨nie [IR 1] widzi coś⟩
  silnik [M1] ◀ 50 % aż ⟨dotyk naciśnięty⟩
  silnik [M3] ◀ 60 % przez 0.4 s
```

Line follower:

```
kiedy start
  powtarzaj zawsze
    jeżeli ⟨[IR 1] widzi coś⟩
      silnik [M1] ↻ obrót w prawo 20 %
      silnik [M2] ↻ obrót w prawo 50 %
    inaczej jeżeli ⟨[IR 2] widzi coś⟩
      silnik [M1] ↻ obrót w prawo 50 %
      silnik [M2] ↻ obrót w prawo 20 %
    inaczej
      silnik [M1] ↻ obrót w prawo 50 %
      silnik [M2] ↻ obrót w prawo 50 %
```

RC car (panel buttons with arrow keys):

```
kiedy [▲] naciśnięty            kiedy [◀] naciśnięty
  silnik [M1] ↻ obrót w prawo 60 %              silnik [M1] ◀ 40 %
  silnik [M2] ↻ obrót w prawo 60 %              silnik [M2] ↻ obrót w prawo 40 %

kiedy [▲] puszczony             kiedy [◀] puszczony
  zatrzymaj [wszystkie]           zatrzymaj [wszystkie]
```

Speed from a slider:

```
kiedy [▲] naciśnięty
  silnik [M1] ↻ obrót w prawo (wartość [Prędkość]) %
  silnik [M2] ↻ obrót w prawo (wartość [Prędkość]) %
```
