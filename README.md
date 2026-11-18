# Note2Learn

A personal study workspace for organizing notes and turning existing academic material into learning activities.

Active project: `C:/Users/ozad2/OneDrive/Desktop/Web Tech Note2Learn`.

## Folder layout

```text
Note2Learn/
├── frontend/
│   ├── index.html
│   ├── profile.html
│   ├── login.html
│   ├── subjects.html
│   ├── notes.html
│   ├── flashcards.html
│   ├── revision.html
│   ├── blueprints.html
│   ├── css/
│   ├── js/
│   │   ├── pages/
│   │   ├── shared/
│   │   └── import/
│   └── assets/
├── api/
│   ├── firebase.js
│   ├── auth.js
│   ├── profile.js
│   ├── library.js
│   ├── flashcards.js
│   └── library-model.js
├── backend/
│   ├── server.mjs
│   ├── firestore.rules
│   ├── firestore.indexes.json
│   └── firebase.emulators.json
├── tests/
├── firebase.json
├── package.json
├── package-lock.json
├── AGENTS.md
├── PROJECT_MEMORY.md
└── README.md
```

- `frontend` contains HTML pages, styles, page behavior, and shared interface helpers.
- `api` contains the browser-side Firebase integrations, data validation, and filtering helpers. These are JavaScript modules, not custom HTTP endpoints.
- `backend` contains database access rules and the local preview server. Firebase supplies the application's persistent backend.
- `tests` contains local interface checks and isolated Firestore rules tests.
- Root configuration files are kept where npm and Firebase expect them.

The source uses ordinary HTML, CSS, and JavaScript. No frontend framework or build step is required. Explanations belong in this document; project source files contain no comments.

## Start the application

Open a terminal in the project root and run:

```powershell
npm.cmd run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173).

If an older preview is running, stop it with Ctrl+C first. The command is unchanged, but it now starts `backend/server.mjs`. Existing page addresses such as `/login.html` and `/notes.html` stay the same.

Node.js is needed for the local preview. No npm installation is required just to start the app. Internet access is needed for the Firebase browser SDK and services. Open pages through the preview server rather than opening HTML files directly.

Only frontend assets and public API integration modules are served. Backend code, rules, tests, configuration files, and project memory are not exposed by the preview server.

## Current features

- Registration, sign-in, sign-out, and password-reset email requests.
- Home dashboard with recent notes, recent flashcards, and actual library/revision counts.
- Separate My profile page with editable name and account details stored in Firestore.
- Light/dark appearance switch, saved in this browser, with neutral charcoal surfaces and muted green accents in dark mode.
- Subtle page/tab transitions that respect reduced-motion preferences.
- Private content is cleared on sign-out and revalidated when returning through browser history.
- Subject creation, viewing, renaming, descriptions, and deletion.
- Note creation, full-text viewing, editing, moving between subjects, and deletion.
- Manual flashcard creation, editing, moving between subjects, search, answer reveal, and deletion.
- Subject-based revision with card flipping, previous/next navigation, self-ratings, and saved progress.
- Search across note titles and full content, with subject filtering.
- Live owner-filtered listings, loading/error states, and useful empty states.
- Deletion confirmations, protection against losing unsaved changes, and stale-edit detection.
- Combined, questions-only, and answers-only import blueprints that can be copied or printed to PDF.

PDF uploading/extraction, quizzes, and advanced study analytics are not implemented yet. Groq is planned as the third integration, alongside Firebase Authentication and Firestore, but is not connected. Its specific feature is still to be selected. OCR remains future scope.

## Firebase setup

Project ID: `note2learn-1827c`. Database: `(default)`.

The browser configuration is in `api/firebase.js`. It identifies the Firebase app; private access is enforced by Firebase Authentication and Firestore rules. The browser SDK is pinned to version 12.19.0. Analytics and Storage are not used in the current release.

Email/password authentication is enabled according to the project owner. If Firebase reports an unauthorized domain, add the actual preview hostname under Authentication > Settings > Authorized domains.

### Publish database rules

1. Open the project's Firestore database in Firebase.
2. Select the Rules tab.
3. Copy the complete contents of `backend/firestore.rules` into the editor.
4. Click Publish.

With an authenticated Firebase CLI, the equivalent command from the project root is:

```powershell
firebase deploy --only firestore:rules --project note2learn-1827c
```

The root `firebase.json` points to this rules file. The previous flashcard phase added flashcard permissions and extended subject deletion protection. Republish the complete rules before using flashcards. Local file changes never publish Firebase rules automatically. The Home/Profile, appearance, and navigation update does not change rules and requires no additional rules publication.

Registration creates an Authentication account before saving its Firestore profile. If profile saving fails, the account still exists: sign in and retry saving the profile instead of registering again.

### Data and deletion rules

- User profiles are accessible only by their owner. User listing and profile deletion stay denied.
- Subjects, notes, and flashcards store the authenticated owner's UID. Listing queries include that UID.
- Every note belongs to an owned subject.
- Subject names allow 1–80 characters and descriptions up to 500.
- Note titles allow 1–200 characters and content up to 60,000. Notes remain plain text with original line breaks; HTML is displayed as text.
- Subject counts are updated atomically when notes or flashcards are created, moved, or deleted. `lastNoteId` and `lastFlashcardId` let the rules verify each matching operation.
- A subject must have zero notes and zero flashcards before deletion. Use the app rather than manually changing counters or records in the console.
- Duplicate subject names are checked on save. This is a normal application safeguard, not a server-enforced uniqueness guarantee for simultaneous creation in separate clients.
- Search runs over the current user's loaded library. Large-library pagination and external search are not part of this phase.
- Future question-bank modules must extend subject deletion protections before their writes are enabled.

## Flashcards and revision

1. Create a subject if you do not already have one.
2. Open Flashcards and choose New flashcard.
3. Enter a question, answer, and subject, then save. Questions allow 2,000 characters; answers allow 10,000.
4. Choose Start revision. Select a subject or revise all cards.
5. Think of the answer and select the card to reveal it. Choose Know it, Needs revision, or Don’t know.
6. A successful rating save advances to the next card. At the last card, the app confirms that you reached the end. Previous/next navigation and returning to the first card do not erase progress.

The latest rating, number of review actions, and last-reviewed timestamp are stored in Firestore. Progress counts distinct rated cards, not repeated rating actions. Editing a card or moving it between subjects preserves its saved progress. This is simple self-assessment, without automatic grading or spaced-repetition scheduling.

Cards are stored in `flashcards/{id}` with question, answer, subjectId, userId, revisionStatus, reviewCount, lastReviewedAt, createdAt, and updatedAt. New cards use revisionStatus `new`; ratings use `known`, `revise`, or `unknown`. Manual cards work independently of notes. Optional linking to a note is not included in this phase.

Subjects now track flashcardCount and lastFlashcardId alongside noteCount and lastNoteId. Existing subjects that do not have the new fields work without a manual migration: their first card operation adds the fields atomically. Deleting a flashcard removes its revision progress after confirmation; deleting a note leaves independently created flashcards intact.

## Import blueprint format

Open Import blueprints from the app. Copy a selected example into a document, or use Print / save PDF. For separate imports, save the questions and answers examples as two PDFs.

- Use selectable text in one column, without scans, tables, diagrams, complex equations, or repeated headers.
- Give questions unique identifiers across the bank: `Q1.`, `Q2.`, and so on.
- Specify `[Short answer]`, `[MCQ]`, `[True/False]`, or `[Descriptive]`.
- In a combined document, put `Answer:` below each question.
- In a separate answer document, use matching identifiers such as `A1.` and `A2.`.
- For MCQs, label options `A.`, `B.`, etc. and supply the correct letter. An optional explanation follows `Explanation:`. The initial format supports one correct option.
- Use `True` or `False` for those answers. Longer answers may span multiple lines.
- Turn off browser-generated headers and footers when printing samples.

These are preparation samples, not an implemented PDF importer. The planned importer will preview extracted pairs for correction and confirmation before permanent saving. Cloud retention of original PDFs is not finalized; browser-local processing with verified content stored in Firestore is the proposed starting point.

## Run checks

Install development-only test dependencies, then run the local suite:

```powershell
npm.cmd ci
npm.cmd test
```

The 32 checks cover validation, blueprint consistency, safe text rendering, filtering, dialogs, save failures, deletion protection, flashcard revision, restored progress, page/module routes, Home/Profile behavior, recent-item links, appearance preferences, cached-page/sign-out protection, and print-preview isolation in both themes. Node may display a notice about experimental VM modules used by the interface tests.

For the eight Firestore test groups, use Java 21 or newer on PATH and run:

```powershell
npm.cmd run test:rules
```

This downloads the pinned Firebase CLI on demand and starts an isolated Firestore emulator using `backend/firebase.emulators.json`. It uses `demo-note2learn`, never the live project, and shuts down afterward. The first run needs internet access. Permission-denied messages are expected when testing rejected operations.

The database suite covers note/card CRUD, subject renaming, ownership isolation, reassignment, counter tampering, stale edits, profile permissions, stored ratings, concurrent operations, and compatibility with older subject documents. The test SDK matches the browser SDK; the gRPC override selects a patched development-only dependency.

After publishing rules, manually verify account isolation, subject/note/card persistence after refresh, search, moving material between subjects, deletion confirmations, and saved revision progress using accounts you control. Automated emulator checks do not prove that the correct rules have been published to Firebase.

No hosting deployment, live account creation, or live database changes are performed by these local tests.

## Home, profile, and appearance

After sign-in, index.html opens Home. Recent notes open their full-text viewer; recent flashcards open the selected card in revision. Counts come from the signed-in user's library; loading or failed sources never display fabricated totals. Missing user profiles are created without overwriting an existing name.

My profile is profile.html. The name can be changed; email is read-only. The page also shows account creation, verification, and sign-in method details.

The header switch saves light/dark mode in browser storage under note2learn-theme; light is the default. Both themes work across the app, login, and import blueprints. The switch shows a sun in light mode and a moon in dark mode. Password visibility uses an accessible eye icon. The approximately 180 ms appearance fade respects reduced-motion preferences.

Sign-out immediately hides and clears private content. Cached private pages remain hidden and reload to validate the current session. Browser Back still navigates history, but a signed-out session returns to login without showing the private workspace. Restart the local preview after this update so the new Profile route is available.


Blueprint printing uses a separate plain document so closing Save/Cancel does not apply print colors to the website. It preserves the current theme and sample selection; the temporary print document is removed after the dialog closes.


## Firebase Hosting

The site uses Firebase Hosting for static pages and Firebase Authentication/Firestore for accounts and data. The local Node server is not deployed.

From the active Desktop project root:

```powershell
npx.cmd --yes firebase-tools@15.36.0 login
npm.cmd run deploy:hosting
```

The deploy command automatically runs the build and publishes only Hosting to note2learn-1827c. It does not publish Firestore rules, indexes, Functions, or database records. If the CLI reports an expired login, run the sign-in command again.

To prepare the files without publishing:

```powershell
npm.cmd run build:hosting
```

backend/prepare-hosting.mjs creates dist with the contents of frontend at its root and the browser API modules in dist/api. dist is generated output and is replaced on each build; edit the source folders instead. Backend code, tests, documentation, npm configuration, and environment files are excluded. Source folder organization and local preview commands stay unchanged.

Hosting is configured in firebase.json with a predeploy build and no-cache headers. This is a normal multi-page site; there is no single-page rewrite. The Firebase CLI version is pinned in the deploy command, so no global installation or new project dependency is required.

The primary Hosting site is https://note2learn.web.app. The website target in .firebaserc maps to the note2learn site, and firebase.json selects that target. Keep both configuration files in Git. The original default site stays at its previous release. After deployment, check sign-in, owner-only data access, saved subjects/notes/cards, theme selection, logout, and blueprint printing. If Firebase reports an unauthorized domain, check Authentication > Settings > Authorized domains for the actual hosting hostname. Hosting deployment does not prove that the current Firestore rules are published; the earlier rules setup instructions still apply.

Published successfully on 2026-11-18: https://note2learn-1827c.web.app. All 31 live files matched the local publish output; the root route, cache headers, and blocked backend/document paths were checked. The 32 local checks passed. Signed-in live workflows still need the owner's check with an existing account.


On 2026-11-18, deployment moved to the cleaner https://note2learn.web.app address. All 31 files matched the local build and private project paths returned 404. The deployment command is unchanged; accounts and Firestore remain in note2learn-1827c.

