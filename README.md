# Note2Learn

Note2Learn is a web-based study platform for keeping subject notes, question banks, and revision material in one place. The aim is to let students reuse the material they already have, including PDFs, instead of typing everything again.

The website is available at [note2learn.web.app](https://note2learn.web.app).

## What it currently has

Users can create an account, sign in, reset their password, and manage their profile. Each account has its own study material stored in Firebase.

- **Home:** Recent notes and flashcards, along with counts of subjects, notes, cards, and reviewed cards.
- **Subjects:** Create, rename, describe, and delete subjects. Subjects containing notes or flashcards must be emptied before deletion.
- **Notes:** Write, read, edit, search, and delete notes, or move them between subjects. Notes currently use plain text.
- **Flashcards:** Manually create question-and-answer cards, search them, edit them, and organize them by subject.
- **Revision:** Flip cards, move through a subject's cards or all cards, and mark answers as known, needing revision, or unknown. Ratings and review progress are saved.
- **Import blueprints:** View, copy, and print sample formats for combined question-and-answer PDFs or separate question and answer files.
- **Appearance:** Light and dark modes, a saved theme preference, and short page transitions.

The current version supports organizing material and revising with manually entered notes and flashcards. PDF uploading and conversion are not available yet; the blueprints are examples for the planned importer.

## What is still to be added

The next main part is PDF importing. It needs to support a combined question-and-answer PDF as well as separate question and answer PDFs. The first version will work with selectable text.

Before anything is saved, users should see a preview of the extracted content. They should be able to correct text, fix question-and-answer matches, and deal with missing or unmatched entries. The reviewed content can then be saved as a question bank and converted into flashcards. Importing PDF text into notes is also still pending.

After importing, the remaining work includes quizzes using suitable saved questions, written-answer practice, saved quiz attempts, and more detailed study progress. Basic counts and flashcard review progress already exist on Home.

Groq is planned as an additional integration, but it is not connected yet. Its specific use still needs to be decided.

## Longer-term possibilities

Scanned PDF recognition, support for complicated document layouts, spaced revision schedules, reminders, and adaptive quizzes are later enhancements. Automatic grading of descriptive answers is also outside the current implementation.

## How the project is built

The website uses HTML, CSS, JavaScript, Firebase Authentication, and Cloud Firestore. Firebase Hosting serves the live site.

- `frontend` holds the pages, styles, and interface behavior.
- `api` holds the browser-side Firebase connection and data operations.
- `backend` holds the local preview server, database rules, and hosting preparation script.
- `tests` holds the automated checks.

To run it locally from the project folder:

```powershell
npm.cmd run dev
```

Then open http://127.0.0.1:5173.

To publish website changes:

```powershell
npm.cmd run deploy:hosting
```

The deployment command prepares the website files and updates the configured Hosting site. Database rules and any future backend services need separate deployment. The generated `dist` folder should not be edited directly.
