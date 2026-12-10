# Workout Log Beta

Tester version of Workout Log: an offline web app for logging a 12-week strength program on a phone. This copy is where the multi-user features (onboarding questions, plan generator) are built and tested, so the original app is never affected.

- Installs to the home screen from Chrome and works with no signal.
- All data stays in the phone's browser storage. Nothing is sent anywhere unless the user exports it.
- First launch shows a not-medical-advice notice and an agreement; the agreement date and terms version are saved and included in the backup.
- Uses its own storage key (`workoutlog.beta.v1`) and cache prefix (`workout-log-beta-`), because GitHub Pages serves it from the same origin as the original app.

## Files
- `program.js`: the program (sessions, exercises, sets and reps by week, guide text).
- `app.js`: the app logic and screens. `TERMS_VER` must be bumped when the agreement text changes.
- `styles.css`, `index.html`, `manifest.webmanifest`, `icons/`, `fonts/`.
- `sw.js`: the offline cache. **Bump `VERSION` on every release** so installed copies update.

Fonts: Inter and Space Grotesk, SIL Open Font License 1.1 (see `fonts/LICENSE.txt`).
