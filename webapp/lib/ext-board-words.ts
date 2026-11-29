// The starter's version of lib/ext-board-words.ts: "the board", whether it is the dashboard's own board or Peek on this
// Mac; the engine asks it again every minute, and a task alert opens the task on the board.
export const BOARD_WORDS = {
  taskDetail: "A bot added a task to your Tasks board",
  label: "The board is down",
  detail: "The board did not answer or refused the bots' key: nothing new is saved until it does",
  downTitle: "The board is down: the bots cannot save",
  downTail: "The engine asks it again every minute; sh scripts/check-setup.sh says what is wrong.",
  okTitle: "The board answers again",
  keyTitle: "The board refused the bots' key",
  /** what to do about a refused key, or null for the engine's own words */
  keyBody: "Run sh scripts/check-setup.sh: it says which key file is missing or wrong." as string | null,
  /** the engine's words for a board that is down, and for a refused key */
  down: /the team's board is down|board did not answer|the portal could not be reached|portal answered HTTP 5\d\d/i,
  key: /refused the agents' key|BoardError.*\b40[13]\b/,
  /** where a member's packages go for a person to review: Peek's Asset page, or the dashboard's own board before the move */
  packagesPlace: "Peek's Asset page (or Packages under Boards)",
  /** a task alert opens the task's own address on the board (true) or the member's card (false) */
  taskLink: true,
};
