# German PDF & Book Reading Assistant

A lightweight, zero-dependency web application for reading German PDFs, books, and articles with instant hover translations, grammatical articles (`der`, `die`, `das`), base lemmas, and native `de-DE` pronunciation.

Designed to be hosted directly on **GitHub Pages**—bypassing browser extension PDF restrictions in Brave, Chrome, Edge, and mobile browsers.

## Features

- **100% Client-Side PDF Reader (PDF.js):** Drag and drop any `.pdf`, `.txt`, `.md`, or `.html` book onto the page. Files never leave your computer.
- **Non-Intrusive Hover Tooltip:** Detects the exact German word under your mouse cursor without selecting text or covering surrounding lines.
- **Grammar & Vocabulary Insights:** Displays noun articles (`der`, `die`, `das`), part of speech, base form (lemma) for conjugated verbs, and alternative meanings.
- **German (`de-DE`) Pronunciation:** Autoplay on hover (toggleable), adjustable speech speed (`0.6x`–`1.4x`), replay button (`R` shortcut), and automatic fallback to Web Speech API.
- **Vocabulary Export:** Automatically caches looked-up words in `localStorage` and lets you export them as an Anki-ready `.csv` file.
- **Dark & Light Mode:** Follows your system theme automatically or switches manually.

## How to Host on GitHub Pages (Free)

1. Create a new public repository on [GitHub](https://github.com/new) (e.g., `german-reader`).
2. Upload `index.html`, `style.css`, `app.js`, and `README.md` to the root of the repository (**Add file → Upload files**).
3. Open your repository's **Settings → Pages**.
4. Under **Build and deployment → Source**, select **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.
5. After ~30 seconds, your reader will be live at `https://<your-username>.github.io/german-reader/`.
