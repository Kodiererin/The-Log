# Cairn

A fast, offline-first private knowledge vault for notes, diagrams, sketches, sticky notes, and calendar plans — built with Electron.

## ✨ Features
- Rich text editor (Quill) with markdown support & slash commands
- Diagram editor (Mermaid) with gallery and code modes
- Sketch canvas (Fabric.js)
- Knowledge graph view (vis-network) & wiki-links / backlinks
- Sticky notes board, pinned top bar & floating pop-out notes
- Calendar & future goals / milestone planner
- Home Dashboard with workspace stats, recent notes & today's focus
- Light / dark themes with 6 customizable accent palettes
- Vault passcode lock & rolling offline backups (JSON)
- PDF and Markdown export
- Fully offline — no internet required after setup

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or later)
- npm (comes with Node.js)

### 1. Clone the repo
```bash
git clone https://github.com/your-username/The-Logs.git
cd The-Logs
```

### 2. Install dependencies
```bash
npm install
```

### 3. Run in development
```bash
npm start
```

### 4. Build the EXE (Windows)
```bash
npm run build:win
```
The installer will be output to the `dist/` folder.

---

## 📦 Offline Libraries

All third-party JS/CSS libraries are **pre-bundled** in `renderer/libs/` and the Inter font is in `renderer/fonts/`.  
The app works **100% offline** — no CDN requests at runtime.

If for any reason the `libs/` folder is missing (e.g. a partial clone), run:
```bash
node scripts/download-libs.js
```

---

## 🏗️ Project Structure

```
The-Logs/
├── main.js              # Electron main process
├── preload.js           # Secure IPC bridge
├── renderer/
│   ├── index.html       # App shell
│   ├── app.js           # Core app logic
│   ├── editor.js        # Rich text editor
│   ├── sidebar.js       # Sidebar & navigation
│   ├── diagram.js       # Diagram editor
│   ├── search.js        # Quick search
│   ├── outline.js       # Document outline
│   ├── libs/            # Bundled 3rd-party libraries (offline)
│   ├── fonts/           # Bundled fonts (offline)
│   └── styles/          # CSS stylesheets
├── assets/
│   └── icon.png
└── package.json
```

## 📄 License
MIT