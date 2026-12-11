# Workout Log Beta

Tester version of Workout Log: an offline web app for logging a 12-week strength program on a phone. This copy is where the multi-user features (onboarding questions, plan generator) are built and tested, so the original app is never affected.

- Installs to the home screen from Chrome and works with no signal.
- All data stays in the phone's browser storage. Nothing is sent anywhere unless the user exports it.
- First launch shows a not-medical-advice notice and an agreement; the agreement date and terms version are saved and included in the backup.
- After the agreement, a setup Q&A asks age, pregnancy, the 7 PAR-Q+ page-1 health questions (any YES needs professional clearance), goal, experience, equipment, days, session length, joints to protect, body weight and start date. Answers are saved on the phone as `DB.profile` and can be changed in Settings. Under-18 and pregnancy are hard stops. Health answers must never go into the tester summary export.
- Uses its own storage key (`workoutlog.beta.v1`) and cache prefix (`workout-log-beta-`), because GitHub Pages serves it from the same origin as the original app.

## Files
- `plan-sample.js`: the sample plan (the original 12-week upper/lower program) as plain data. Each user's plan has this shape and is saved on the phone with their data (`DB.plan`), so it is included in backups. New users start with a copy of the sample; later phases generate the plan from onboarding answers.
- `library.js`: the exercise library (Phase 2 draft, about 90 exercises) with pattern, muscles, equipment settings, level, joint stress, a one-line cue and `librarySwaps(id, joint, setting)`. Not loaded by the app until the Phase 4 generator. Check it with `node tools/check-library.js .`
- `engine.js`: `buildProgram(plan)` turns a stored plan into the program the app uses: weekly prescriptions by phase, RIR targets, ramp-up sets, session length estimates and demo links. No plan content lives here.
- `app.js`: the app logic and screens. `TERMS_VER` must be bumped when the agreement text changes.
- `styles.css`, `index.html`, `manifest.webmanifest`, `icons/`, `fonts/`.
- `sw.js`: the offline cache. **Bump `VERSION` on every release** so installed copies update.

Fonts: Inter and Space Grotesk, SIL Open Font License 1.1 (see `fonts/LICENSE.txt`).
