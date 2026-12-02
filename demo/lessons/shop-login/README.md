# Break it: "How a Login Works"

A step-by-step lesson over `demo/shop/auth`. At every step you can remove that function and see what a person would really see: a blank page, a stuck button, an error message or the whole site down.

```
node demo/lessons/shop-login/capture.mjs   # about 1.5 min, needs Google Chrome; rewrites captures.json and shots/
```

To see it in Code Atlas, copy this folder to `code-atlas/lessons/shop-login/` before scanning (the README's demo steps do this). `scan.mjs` checks that every step points at a real function on the map and writes `lessons.js`. Then the map shows **Break it**, and each function in the lesson gets a *What if this is removed?* button that opens `lesson.html` on that step.

- **Measured, not guessed.** `capture.mjs` copies `demo/shop/auth` to a temp folder and changes one function. It starts the real server and opens real Chrome, which types the demo login and presses Sign in. Three seconds later it records the screen, the page text, every request, the browser console and the server log. That is 14 functions × 3 ways to break × 2 passwords = 84 runs. The real `demo/shop` files are never changed.
- **Two views.** *Beginner* (the default) shows a flat diagram with plain names, one "Remove this step" button, the normal screen next to the broken one, and a sentence on what the person sees and why. *Technical* adds the three ways to break, both passwords, status codes, browser console, server log and the code.
- **Editable.** Click any lesson text to change it. Edits are saved in this browser. **Export edits** downloads `lesson.json` with them; copy it over this folder's `lesson.json` to keep them. Captured results can't be edited, because they are evidence.
- **Link to a failure:** `lesson.html#lesson=shop-login&step=14&mode=deleted&view=tech`.
- `lesson.json`: `root` is the folder the step functions live in (`auth/`), and each step names its function (`fn`), its box, the plain message (`say`), the technical label (`tag`), beginner text (`text`), technical text (`dev`) and why it breaks when removed (`why`).

Limits: results hold for these two inputs (right and wrong password). The function finder counts braces, which works for this demo but not for arbitrary code. It only handles JavaScript, and only this demo has a lesson so far.
