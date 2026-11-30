<p align="center">
  <img src="frontend/assets/mark.svg" width="96" alt="Note2Learn logo">
</p>

<h1 align="center">Note2Learn</h1>

<p align="center">
  A study workspace for turning class PDFs into editable notes, flashcards, and quizzes.
</p>

<p align="center">
  <a href="https://note2learn.web.app">Open Note2Learn</a>
</p>

<p align="center">
  <img src="docs/landing.png" alt="Note2Learn landing page with the interactive SQL Joins demo">
</p>

Note2Learn helps students reuse the course material they already have. Organize it by subject, review what was extracted from a PDF, and save study material you can come back to. The public landing page includes a sample SQL Joins demo you can try before signing in.

## Student workspace

<p align="center">
  <img src="docs/workspace.png" alt="Student workspace showing subject totals, recent notes, and recent flashcards">
</p>

- Organize study material by subject and find recent notes, flashcards, question banks, and quiz scores from Home.
- Write and edit formatted notes in a full-page editor. Download a note or an individual flashcard as a PDF.
- Create flashcards manually or import question-and-answer pairs. Flip and rate your cards in Revision.
- Practice with multiple-choice and true/false quizzes or compare written answers with a reference answer. Scored attempts are saved to your history.

## PDF import

<p align="center">
  <img src="docs/pdf-import.png" alt="PDF import preview with three matched SQL questions and answers ready for review">
</p>

Import a PDF with selectable text to create an editable note. For flashcards and question banks, use a combined PDF or a question PDF and an answer PDF with matching numbers. The import blueprint shows sample formats. Review and correct the extracted content before saving.

PDF.js reads the files in the browser. If you choose Groq cleanup, the local server sends the extracted text to Groq. You can review the result, edit it, or restore the original extraction.

## Plans and owner dashboard

| Plan | Characters per note | Flashcards per import | Groq note cleanup |
| --- | ---: | ---: | --- |
| Free | 25,000 | 25 | Format |
| Pro | 50,000 | 50 | Format and Clarify |
| Max | 100,000 | 75 | Format, Clarify, and Add study context |

Pro and Max can save question banks, start quizzes from them, and generate flashcards from study notes with Groq. Each saved question bank can contain up to 40 pairs.

<p align="center">
  <img src="docs/owner-dashboard.png" alt="Owner dashboard showing Free, Pro, and Max accounts and subscription details">
</p>

The owner signs in through `admin-login.html` to view account activity, change plans, and review recorded Groq requests and tokens by month. Paid access is assigned manually. The screenshots use sample accounts and study material.

## Technology stack

| Layer | Tools and responsibilities |
| --- | --- |
| Frontend | HTML, CSS, and vanilla JavaScript, with Quill for rich-text editing and PDF.js for text extraction |
| Accounts and data | Firebase Authentication for email and password sign-in, Cloud Firestore for study data, subscriptions, and access rules |
| Local backend | Node.js for serving the app and handling Groq requests with a server-side key |
| Hosting | Firebase Hosting for the public landing page and the workspace |

`frontend/` holds the pages and styles, `api/` holds the browser-side data modules, `backend/` holds the local server and Firestore rules, and `tests/` holds the automated checks.

## Run on a fresh Windows PC

1. Install **Node.js 26** with npm. The project was tested on Node.js 26.7.0.
2. Clone the repository with Git, or download and extract its ZIP. Open PowerShell in the extracted project folder, where `package.json` is located.
3. Install the locked dependencies and start the local server.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). With internet access, sign in using your existing Note2Learn account or create a student account. This checkout uses the configured Firebase project and its published Firestore rules. Press `Ctrl+C` to stop the local server.

### Enable Groq locally

In the project root, create a file named `.env` next to `package.json` and add your Groq key.

```dotenv
GROQ_API_KEY=your-key-here
```

Restart `npm.cmd run dev`. The local server provides PDF note cleanup and flashcard generation. Keep `.env` private. The hosted build supports the regular study workflows, and Groq runs through the local Node server in this setup.

For optional Groq usage tracking, install the Google Cloud CLI on your development PC. Run `gcloud auth application-default login` with a Google account that can write to the project's Firestore, add `GROQ_USAGE_TRACKING=1` to `.env`, and restart the server.

### Test and deploy

```powershell
npm.cmd test
```

To publish frontend changes, authenticate with the Firebase CLI and run `npm.cmd run deploy:hosting`. To publish a Firestore rules change, use:

```powershell
npx.cmd --yes firebase-tools@15.36.0 deploy --only firestore:rules --project note2learn-1827c
```
