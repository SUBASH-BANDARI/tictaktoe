// server/index.js
import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";

const app = express();

// Allow all origins for local dev (fine for now)
app.use(cors({ origin: "*" }));

app.get("/", (_req, res) => {
  res.send("TTT server up");
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" },
});

const PORT = process.env.PORT || 3001;

/**
 * rooms: Map<roomId, {
 *   players: Array<{ id: string, symbol: "X"|"O" }>,
 *   board: Array<null|"X"|"O">,
 *   turn: "X"|"O",
 *   winner: null|"X"|"O"|"DRAW"
 * }>
 */
const rooms = new Map();

function emptyBoard() {
  return Array(9).fill(null);
}

function checkWinner(board) {
  const lines = [
    [0, 1, 2],[3, 4, 5],[6, 7, 8],
    [0, 3, 6],[1, 4, 7],[2, 5, 8],
    [0, 4, 8],[2, 4, 6],
  ];

  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }

  if (board.every((x) => x !== null)) return "DRAW";
  return null;
}

function sanitizeRoomId(roomId) {
  return String(roomId || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

function stateForRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  return {
    roomId,
    board: room.board,
    turn: room.turn,
    winner: room.winner,
    players: room.players.map((p) => ({ symbol: p.symbol })),
  };
}

io.on("connection", (socket) => {
  // Join / create room
  socket.on("join_room", ({ roomId }) => {
    const id = sanitizeRoomId(roomId);
    if (!id) {
      socket.emit("error_message", { message: "Invalid room code." });
      return;
    }

    let room = rooms.get(id);
    if (!room) {
      room = {
        players: [],
        board: emptyBoard(),
        turn: "X",
        winner: null,
      };
      rooms.set(id, room);
    }

    // Already joined
    const existing = room.players.find((p) => p.id === socket.id);
    if (existing) {
      socket.join(id);
      socket.emit("state_update", { state: stateForRoom(id), yourSymbol: existing.symbol });
      return;
    }

    // Room full
    if (room.players.length >= 2) {
      socket.emit("room_full", { message: "Room already has 2 players." });
      return;
    }

    // Assign symbol
    const symbol = room.players.length === 0 ? "X" : "O";
    room.players.push({ id: socket.id, symbol });

    socket.join(id);

    // Send joiner their symbol + current state
    socket.emit("state_update", { state: stateForRoom(id), yourSymbol: symbol });

    // Broadcast players + state to room
    io.to(id).emit("players_update", { players: room.players.map((p) => ({ symbol: p.symbol })) });
    io.to(id).emit("state_update", { state: stateForRoom(id) });
  });

  // Player move
  socket.on("player_move", ({ roomId, index }) => {
    const id = sanitizeRoomId(roomId);
    const room = rooms.get(id);
    if (!room) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    if (room.winner) return; // already finished
    if (player.symbol !== room.turn) return; // not your turn
    if (typeof index !== "number" || index < 0 || index > 8) return;
    if (room.board[index] !== null) return;

    room.board[index] = player.symbol;

    const winner = checkWinner(room.board);
    room.winner = winner;

    if (!winner) {
      room.turn = room.turn === "X" ? "O" : "X";
    }

    io.to(id).emit("state_update", { state: stateForRoom(id) });
  });

  // Restart game
  socket.on("restart_game", ({ roomId }) => {
    const id = sanitizeRoomId(roomId);
    const room = rooms.get(id);
    if (!room) return;

    // Only allow restart if the requester is a player in the room
    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    room.board = emptyBoard();
    room.turn = "X";
    room.winner = null;

    io.to(id).emit("state_update", { state: stateForRoom(id) });
  });

  socket.on("disconnect", () => {
    // Remove from any rooms
    for (const [roomId, room] of rooms.entries()) {
      const idx = room.players.findIndex((p) => p.id === socket.id);
      if (idx !== -1) {
        room.players.splice(idx, 1);

        if (room.players.length === 0) {
          rooms.delete(roomId);
        } else {
          io.to(roomId).emit("opponent_left", { message: "Opponent left the room." });
          io.to(roomId).emit("players_update", { players: room.players.map((p) => ({ symbol: p.symbol })) });
          io.to(roomId).emit("state_update", { state: stateForRoom(roomId) });
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
