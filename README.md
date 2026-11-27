<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="YY Todo" width="128" height="128">
</p>

<h1 align="center">YY Todo</h1>

<p align="center">
  <a href="#中文">中文</a> · <a href="#日本語">日本語</a> · <a href="#english">English</a>
</p>

<p align="center">
  <img src="docs/capsule.png" alt="" height="60">
</p>
<p align="center">
  <img src="docs/list.png" alt="" width="340">
</p>

<p align="center"><sub>收起时是一颗胶囊，多条同时计时各自显示 / 展开后的清单，正在计时的排在最上面</sub></p>

---

## 中文

YY Todo 是一款常驻在屏幕顶部的待办与计时小组件，macOS 专用。平时它是一颗小小的胶囊，鼠标移上去或点一下就展开成清单，移开自动收起。记一件事、点开始、看它走了多久，就这么简单。

### 特点

- **多项同时计时**：人在做一件事，AI 在跑另一件事，两条各走各的秒，互不打断。
- **在计时的排在最上面**：越早开始越靠前，暂停后回到原位。序号始终是你手动排的顺序，不会乱跳。
- **每条都记录起止时间**：开始、暂停、继续，每一段都单独记下几点到几点。
- **目标时长倒计时**：添加时写 `写周报 30m` 或 `复盘 1.5h`，开始后按剩余时间倒数，到点提醒。
- **今日专注**：按真正过了多久累计，两条同时跑 1 小时算 1 小时。
- **清单该有的都有**：子项、拖动排序、双击改名、完成后自动归档到历史。
- **存进 Obsidian**：近 7 天的完成记录一键写成 Markdown，按天分节。
- **纯本地**：数据存在你电脑上的 SQLite 里，不联网，没有账号。

### 安装

需要 macOS 11 或更新版本。

```bash
git clone https://github.com/yue940209/yy-todo.git
cd yy-todo
npm install
npm run build
```

构建完成后，安装包在 `src-tauri/target/release/bundle/dmg/YY Todo_0.1.0_aarch64.dmg`。

应用没有经过 Apple 公证，第一次打开如果被系统拦下，在终端执行一次：

```bash
xattr -dr com.apple.quarantine "/Applications/YY Todo.app"
```

只想先试试的话，`npm run dev` 可以直接跑起来。

### 怎么用

| 操作 | 说明 |
| --- | --- |
| 鼠标移到胶囊上，或点一下 | 展开清单；移开自动收起 |
| 图钉 | 保持展开，不自动收起 |
| `Esc` | 收起 |
| 输入文字，按回车 | 添加一条待办 |
| `任务名 30m` / `任务名 1.5h` | 添加的同时设好目标时长 |
| 输入时按 `Tab` | 把这条添加为上一条的子项 |
| 点左边的圆圈 | 完成；再点一次取消 |
| 双击文字 | 修改内容 |
| 行右侧 `▶` / `⏸` | 开始、暂停、继续计时，可以多条同时进行 |
| 行右侧 `⏲` | 选 15 / 30 / 45 / 60 分钟，或不限时 |
| 按住序号上下拖 | 调整顺序 |
| `Option + T` | 在任何应用里呼出 YY Todo |
| 在程序上点右键 | 弹出菜单：切换程序坞图标显示、退出 |
| 菜单栏右上角的小图标 | 左键呼出 YY Todo，右键是同一个菜单。菜单栏图标很多时，它可能被挤到屏幕顶部的刘海后面看不见，所以右键菜单在程序上也有一份 |
| 右上角的 ✕ | 退出程序；还在计时的任务会停在那一刻 |
| 顶栏「历史」 | 看每条什么时候记下、什么时候完成、用了多久 |
| 历史页「复制近 7 天」 | 复制成 Markdown |
| 历史页「存到 Obsidian」 | 写进 Obsidian 库里的一篇文档 |
| 历史页「更改…」 | 换一个保存的文件夹或文件名；手动改过后会出现「恢复默认」 |

它默认不在程序坞显示图标，菜单栏右上角会有一个小图标，右键可以打开程序坞图标或退出。看不到这个小图标时，用 `Option + T` 呼出、右上角的 ✕ 退出，都不受影响。

### 数据

- 待办和计时记录：`~/Library/Application Support/com.yytodo.mac/todo.db`
- 存到 Obsidian：默认写到当前打开的库里的 `raw/sources/YY Todo 完成记录.md`，每次保存覆盖同一天的记录，其他日期保留。点旁边的「更改…」就能换位置。

### 许可证

[MIT](LICENSE)

---

## 日本語

YY Todo は、画面の上端に常駐する macOS 向けの ToDo ＆タイマーウィジェットです。普段は小さなカプセルで、マウスを乗せるかクリックするとリストが広がり、離すと自動で閉じます。書いて、開始して、どれだけ進んだか見る。それだけのシンプルさです。

### 特徴

- **同時に複数のタイマー**：自分が一つの作業をしながら、AI に別の作業を走らせる。それぞれ独立してカウントされ、邪魔し合いません。
- **計測中のタスクが上に**：開始が早い順に並び、一時停止すると元の位置に戻ります。番号は手動で並べた順のままなので、入り乱れません。
- **1 タスクごとに開始・終了を記録**：開始、一時停止、再開のそれぞれを記録します。
- **目標時間のカウントダウン**：`レポート 30m` や `振り返り 1.5h` のように入力すると、残り時間でカウントダウンし、時間になると知らせます。
- **今日の集中時間**：実際に経過した時間で数えます。2 つ同時に 1 時間進めても 1 時間です。
- **リストの基本機能**：サブタスク、ドラッグ並べ替え、ダブルクリックで改名、完了済みは自動で履歴へ。
- **Obsidian へ保存**：直近 7 日間の完了記録をワンクリックで Markdown に書き出します。日ごとに区切られます。
- **完全ローカル**：データはお使いの Mac の SQLite に保存されます。ネットワーク通信もアカウントも不要です。

### インストール

macOS 11 以降が必要です。

```bash
git clone https://github.com/yue940209/yy-todo.git
cd yy-todo
npm install
npm run build
```

ビルドが終わると、インストーラーは `src-tauri/target/release/bundle/dmg/YY Todo_0.1.0_aarch64.dmg` にあります。

アプリは Apple の公証を受けていないため、初回起動時にブロックされた場合はターミナルで一度だけ実行してください。

```bash
xattr -dr com.apple.quarantine "/Applications/YY Todo.app"
```

まずは試してみたい場合は `npm run dev` で直接起動できます。

### 使い方

| 操作 | 説明 |
| --- | --- |
| カプセルにマウスを乗せる、またはクリック | リストを展開。離すと自動で閉じる |
| ピン | 展開したまま固定 |
| `Esc` | 閉じる |
| 文字を入力して Enter | タスクを追加 |
| `タスク名 30m` / `タスク名 1.5h` | 追加と同時に目標時間を設定 |
| 入力中に `Tab` | 直前のタスクのサブタスクとして追加 |
| 左の丸をクリック | 完了。もう一度で取り消し |
| 文字をダブルクリック | 内容を編集 |
| 行の右側 `▶` / `⏸` | 開始・一時停止・再開。複数を同時に実行できます |
| 行の右側 `⏲` | 15 / 30 / 45 / 60 分、または無制限を選択 |
| 番号をつかんで上下にドラッグ | 並べ替え |
| `Option + T` | どのアプリからでも呼び出す |
| プログラム上で右クリック | メニューを表示：Dock アイコンの表示切り替え、終了 |
| メニューバー右上の小さなアイコン | 左クリックで YY Todo を呼び出し、右クリックで同じメニューを表示。メニューバーのアイコンが多いときは、画面上部のノッチの後ろに隠れて見えないことがあるため、プログラム上の右クリックでも同じメニューを出せます |
| 右上の ✕ | 終了。計測中のタスクはその時点で止まります |
| 上部の「历史」 | 各タスクの記録時刻・完了時刻・所要時間を表示 |
| 履歴の「复制近 7 天」 | Markdown としてコピー |
| 履歴の「存到 Obsidian」 | Obsidian のボールトに 1 つの文書として書き出す |
| 履歴の「更改…」 | 保存先のフォルダやファイル名を変更。手動で変えた場合のみ「恢复默认」（既定に戻す）が表示されます |

アプリケーションのアイコンはデフォルトで Dock に表示されません。メニューバーの右上に小さなアイコンがあり、右クリックで Dock アイコンの表示変更や終了ができます。このアイコンが見えない場合も、`Option + T` で呼び出す、右上の ✕ で終了する、プログラム上で右クリックしてメニューを開く、という操作は使えます。

※ アプリ内の表示は現在中国語のみです。

### データ

- タスクと計測記録：`~/Library/Application Support/com.yytodo.mac/todo.db`
- Obsidian への保存：デフォルトで、開いているボールト内の `raw/sources/YY Todo 完成记录.md` に書き込みます。同じ日付は上書きされ、他の日付はそのまま残ります。横の「更改…」で保存先を変更できます。

### ライセンス

[MIT](LICENSE)

---

## English

YY Todo is a to-do and timer widget for macOS that lives at the top of your screen. Most of the time it's a small capsule. Hover or click and it unfolds into a list; move away and it tucks itself back. Write a task, hit start, see how long it's been running. That's it.

### Features

- **Multiple timers at once.** You work on one thing while AI runs another. Each timer counts on its own and none of them interrupts the others.
- **Running tasks float to the top**, earliest first, and drop back into place when paused. Numbers always follow the order you set by hand, so they never jump around.
- **Every task keeps its start and end times.** Start, pause and resume are each recorded as their own segment.
- **Target countdown.** Type `Report 30m` or `Review 1.5h` when adding a task and it counts down the remaining time, with a heads-up when it's up.
- **Focus time today** is real elapsed time: two tasks running side by side for an hour count as one hour.
- **The list basics are all there.** Sub-tasks, drag to reorder, double-click to rename, completed items archived to history automatically.
- **Save to Obsidian.** Export the last 7 days of completed items to Markdown, grouped by day.
- **Fully local.** Your data lives in SQLite on your Mac. No network, no account.

### Install

Requires macOS 11 or later.

```bash
git clone https://github.com/yue940209/yy-todo.git
cd yy-todo
npm install
npm run build
```

When the build finishes, the installer is at `src-tauri/target/release/bundle/dmg/YY Todo_0.1.0_aarch64.dmg`.

The app is not notarized by Apple. If macOS blocks it on first launch, run this once in Terminal:

```bash
xattr -dr com.apple.quarantine "/Applications/YY Todo.app"
```

To just try it out, `npm run dev` runs the app directly.

### Using it

| Action | What it does |
| --- | --- |
| Hover over the capsule, or click it | Unfold the list; folds back when you leave |
| Pin | Keep it unfolded |
| `Esc` | Fold |
| Type and press Enter | Add a task |
| `Task 30m` / `Task 1.5h` | Add the task and set a target duration |
| Press `Tab` while typing | Add it as a sub-task of the previous item |
| Click the circle on the left | Complete; click again to undo |
| Double-click the text | Edit |
| `▶` / `⏸` on the right of a row | Start, pause, resume. Several can run at once |
| `⏲` on the right of a row | Pick 15 / 30 / 45 / 60 minutes, or no limit |
| Drag the number up or down | Reorder |
| `Option + T` | Summon it from any app |
| Right-click on YY Todo | Open the menu: toggle the Dock icon, quit |
| Small icon at the right of the menu bar | Left-click to show YY Todo; right-click opens the same menu. When the menu bar is crowded this icon can be pushed behind the notch at the top of the screen, so the menu is also available by right-clicking on YY Todo itself |
| ✕ at the top right | Quit. A running timer stops at that moment |
| "History" in the top bar | When each task was created and completed, and how long it took |
| "Copy last 7 days" in History | Copy as Markdown |
| "Save to Obsidian" in History | Write it into a single note in your vault |
| "更改…" (Change) in History | Pick a different folder or file name. "恢复默认" (Reset) appears only after you change it by hand |

By default the app doesn't show an icon in the Dock. There's a small icon at the right of the menu bar; right-click it to show the Dock icon or quit. If you can't see that icon, `Option + T` still shows YY Todo and ✕ at the top right still quits it.

Note: the app's interface is currently in Chinese only.

### Data

- Tasks and time records: `~/Library/Application Support/com.yytodo.mac/todo.db`
- Obsidian export: by default it writes to `raw/sources/YY Todo 完成记录.md` inside the vault you have open. Each save overwrites the current day and leaves other days untouched. Click "更改…" next to "Save to Obsidian" to change the location.

### License

[MIT](LICENSE)
