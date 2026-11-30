# TMS Revision Quest

An interactive revision website for Tahwita Modern School (Grades 1–9), with read-aloud on every question and a teacher results dashboard.

- **Students** pick their grade, pick their class section, type their name, and start. They don't need an account.
- **Teachers** sign in at `/teacher.html` with the staff password to see results.

---

## 1. Deploy to Netlify (one time, about 10 minutes)

> ⚠️ Don't use Netlify's drag-and-drop ("Netlify Drop"). It only uploads plain files, so the results server (the part that saves students' work) won't run. Use option A or B instead.

### Option A: GitHub (recommended; updates go live automatically)
1. Create a free account at github.com and make a new **private** repository, e.g. `tms-revision`.
2. Upload everything in this folder to the repository (on the repository page, click **Add file → Upload files** and drag in the folder contents, including the `netlify` and `site` folders and `netlify.toml`, `package.json` and `package-lock.json`).
3. In Netlify, click **Add new site → Import an existing project → GitHub**, then choose the repository. Leave the build settings as they are (they're read from `netlify.toml`) and click **Deploy**.
4. Set the staff password (step 2 below).

### Option B: Netlify CLI (from a computer with Node.js)
```bash
npm install
npx netlify-cli login
npx netlify-cli deploy --build --prod
```

## 2. Set the teacher password (required)
In Netlify, go to **Site configuration → Environment variables → Add a variable**:

| Key | Value |
|---|---|
| `TEACHER_PASSWORD` | a strong staff password that you choose (do not write it in any file) |
| `SESSION_SECRET` *(optional)* | any long random text |

Then go to **Deploys → Trigger deploy → Deploy site** so the password takes effect.

Results are stored in **Netlify Blobs**, which is built in and needs no setup or database account.

## 3. First steps for teachers
1. Open `https://YOUR-SITE.netlify.app/teacher.html` and sign in.
2. Open **⚙️ Class sections** and enter each grade's sections (e.g. Grade 1: `A, B, C, D, E`). Until you do this, students see A, B, C and D.
3. Share the main link with students and parents.

**On the dashboard:**
- **Students**: best score per part (green 3★, yellow 2★, red 1★), the number of attempts, and when each student was last active. Click a name to see every question from their first attempt and what they answered.
- **Questions to reteach**: questions sorted by how many students got them wrong on their first attempt, with the most common wrong answer.
- **Writing**: each student's finished paragraph.
- **Download CSV**: opens in Excel or Google Sheets.
- **Merge**: if a student typed their name two different ways ("Omar Ali" and "Omer Ali"), open one and merge it into the other. Differences in capitals and spaces are merged automatically.

## 4. How scoring works
- Every question allows one retry with a hint. After a second miss, the answer is shown and read aloud.
- The **score** is the number of questions right on the **first try**. 90% or more = 3★, 60% or more = 2★, anything else = 1★.
- Students can replay any part. Teachers see the best attempt, the first attempt and the number of attempts.
- If the internet drops, results are saved on the device and sent automatically later.

## 5. Adding more booklets (Grades 2–9, Term II, …)
Each booklet is a single file in `site/content/`, for example `g1-t1-english.json`. To add one:
1. Create the booklet file (Claude can convert a booklet PDF into this format).
2. Put its pictures in `site/img/`.
3. Add a line for it in `site/content/catalog.json` under the right grade.

The site, the audio and the teacher dashboard pick it up automatically.

**Exercise types available:** `flashcards`, `pickPicture`, `mcq` (single, multi-select or open), `inline` (choose a word in a sentence), `fill` (word bank), `tapWords`, `nounKind`, `nounVerb`, `builder` (sentence builder), `frame` (own sentence), `order`, `sort`, `story` (read-along), `factcards`, `choosePath`, `paragraph`.

## 6. Testing on your own computer (optional)
```bash
npm install
npm run dev        # http://localhost:8888, teacher password: test
```

## Notes
- Read-aloud uses the device's built-in voices (free and works offline). The voice sounds slightly different on iPhone, Android and Windows. The 🐢 button reads more slowly.
- Children's data is limited to the name they type, their class and their answers. No email addresses, passwords or tracking.
- Font: Andika (SIL Open Font License), designed for early readers.
