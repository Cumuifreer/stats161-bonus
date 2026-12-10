# GameHub

GameHub is my UCLA STAT 161 bonus project. It compares how people and an AI playtester rate two versions of each of four puzzle games. The local study has 40 AI ratings and 48 human ratings from P01–P06.

## Run on a Mac

Install Google Chrome and Node.js 24 or later with npm. From the project directory, run:

```sh
./start.command
```

The launcher installs dependencies and opens [GameHub](http://127.0.0.1:4173). Select **Game Library** to play or **Results** to view the saved ratings and download the data. Only AI play requires ChatGPT sign-in. Quit from **Settings** or press Control-C in the terminal.

## Experiment

| Game | Change to the original | Counted move |
| --- | --- | --- |
| Water Sort | Only the top layer of each tube is visible at first. Exposed layers stay visible after a pour or Undo. | Pour attempt |
| Gem Match | Matching four gems in a line creates a bomb. Matching the bomb clears the surrounding 3×3 area. | Adjacent swap |
| 2048 | A diagram shows why sliding 2, 2, 4, empty to the left gives 4, 4, empty, empty before a new tile appears. | Directional slide |
| Retroban | Pushing a crate into a non-goal wall corner shows an Undo reminder. | Directional step or push |

Each session ends at the first board completion or loss, 12 attempted moves, or 120 seconds of active play, whichever comes first. This includes AI decision time and excludes pauses. Players rate engagement, functionality and willingness to continue from 1 to 10, explain their scores and give functionality pros and cons. The total ranges from 3 to 30.

In **Human Study**, select a participant and choose **Enter participant session**. Recruit six other players who have never played either version. Each plays both versions of every game in a randomized game order. For each game, three participants start with the original and three with the modification. The session screen hides the version label and asks for ratings after each game. Submit names separately in the course Google Form.

The AI trials used `gpt-6.2-sol` with `xhigh` reasoning. Each trial starts with a fresh browser and model conversation. The agent sees screenshots and uses clicks, key presses and scrolling. Its prompts omit the build label, study hypotheses and other players’ ratings. The exact prompts and tools are in [server/agent.mjs](server/agent.mjs).

## Data and reproduction

- The [AI ratings table](data/ai-ratings.csv) lists the scores and feedback by game, version and trial number.
- [Study data](data/study.json) contains the anonymous ratings, written feedback and assignments. For human records, `position` is the session number (1–8) and `within` identifies which version the participant plays first or second. GameHub keeps entry and correction details in local private storage.
- [Trial records](data/trials/) contain screenshots, actions and outcomes. The `attempt` field in the study data identifies the matching folder. Two additional attempts ended with connection failures and produced no ratings.
- The [source list](games/SOURCES.md) gives the upstream revisions, licenses and files changed for each modification.

Open **Results** with the included data to reproduce the version means and modified-minus-original differences. The [analysis code](server/analysis.mjs) uses paired differences for human scores and independent samples with Welch intervals for AI scores. It also compares the two human play orders. The 95% intervals are exploratory given the small samples.

For a separate run, start `./start.command --dev`. The first launch creates new assignments in `.local/development/`. Sign in under **Settings**, select the model and effort, then choose **AI Playtester → Run remaining trials**. Random boards and model decisions can vary. Run `npm test` for the statistics, assignment and Chrome game tests.
