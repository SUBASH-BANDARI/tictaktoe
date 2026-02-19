import { useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";

function makeRoomId(len = 4) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function getRoomFromUrl() {
  const url = new URL(window.location.href);
  return (url.searchParams.get("room") || "").toUpperCase();
}

function setRoomInUrl(roomId) {
  const url = new URL(window.location.href);
  url.searchParams.set("room", roomId);
  window.history.replaceState({}, "", url.toString());
}

function Square({ value, onClick, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 90,
        height: 90,
        fontSize: 40,
        fontWeight: 700,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      {value || ""}
    </button>
  );
}

export default function App() {
  const SERVER_URL = "http://localhost:3001";
  const socket = useMemo(() => {
    return io(SERVER_URL);



  }, [SERVER_URL]);

  const [roomId, setRoomId] = useState(getRoomFromUrl());
  const [connected, setConnected] = useState(false);
  const [yourSymbol, setYourSymbol] = useState(null); // "X" | "O"
  const [players, setPlayers] = useState([]); // [{symbol}]
  const [board, setBoard] = useState(Array(9).fill(null));
  const [turn, setTurn] = useState("X");
  const [winner, setWinner] = useState(null); // null|"X"|"O"|"DRAW"
  const [message, setMessage] = useState("");

  useEffect(() => {
    function onConnect() {
      setConnected(true);
      setMessage("");
      const urlRoom = getRoomFromUrl();
      if (urlRoom) {
        setRoomId(urlRoom);
        socket.emit("join_room", { roomId: urlRoom });
      }
    }

    function onDisconnect() {
      setConnected(false);
    }

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    socket.on("error_message", ({ message }) => setMessage(message));
    socket.on("room_full", ({ message }) => setMessage(message));
    socket.on("opponent_left", ({ message }) => setMessage(message));
    socket.on("players_update", ({ players }) => setPlayers(players));

    socket.on("state_update", ({ state, yourSymbol }) => {
      if (!state) return;
      setBoard(state.board);
      setTurn(state.turn);
      setWinner(state.winner);
      if (state.roomId) {
        setRoomId(state.roomId);
        setRoomInUrl(state.roomId);
      }
      if (yourSymbol) setYourSymbol(yourSymbol);
      if (state.players) setPlayers(state.players);
    });

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [socket]);

  const inRoom = Boolean(roomId);
  const bothPlayersJoined = players.length === 2;
  const isYourTurn = yourSymbol && turn === yourSymbol && !winner;
  const statusText = !inRoom
    ? "Create or join a room"
    : winner
      ? winner === "DRAW"
        ? "Draw!"
        : `Winner: ${winner}`
      : bothPlayersJoined
        ? `Turn: ${turn} ${isYourTurn ? "(Your turn)" : "(Opponent)"}`
        : "Waiting for opponent to join…";

  function createRoom() {
    const id = makeRoomId(4);
    setRoomId(id);
    setRoomInUrl(id);
    setMessage("");
    socket.emit("join_room", { roomId: id });
  }

  function joinRoom(id) {
    const clean = (id || "").toUpperCase().trim();
    if (!clean) return;
    setRoomId(clean);
    setRoomInUrl(clean);
    setMessage("");
    socket.emit("join_room", { roomId: clean });
  }

  function clickCell(i) {
    if (!inRoom) return;
    if (!bothPlayersJoined) return;
    if (!isYourTurn) return;
    socket.emit("player_move", { roomId, index: i });
  }

  function restart() {
    if (!inRoom) return;
    socket.emit("restart_game", { roomId });
  }

  return (
    <div style={{ fontFamily: "system-ui, Arial", padding: 20, maxWidth: 520 }}>
      <h2>Multiplayer Tic-Tac-Toe</h2>

      <div style={{ marginBottom: 10 }}>
        <div><b>Server:</b> {SERVER_URL}</div>
        <div><b>Socket:</b> {connected ? "Connected" : "Disconnected"}</div>
        {inRoom && <div><b>Room:</b> {roomId}</div>}
        {yourSymbol && <div><b>You:</b> {yourSymbol}</div>}
      </div>

      {!inRoom && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}>
          <button onClick={createRoom}>Create Game</button>
          <JoinBox onJoin={joinRoom} />
        </div>
      )}

      {inRoom && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ marginBottom: 6 }}><b>Status:</b> {statusText}</div>
          <div style={{ display: "flex", gap: 10, marginBottom: 6 }}>
            <button onClick={() => navigator.clipboard.writeText(window.location.href)}>
              Copy Invite Link
            </button>
            <button onClick={restart} disabled={!bothPlayersJoined}>
              Restart
            </button>
          </div>
          <div style={{ color: "#444", fontSize: 13 }}>
            Share the link with your friend. Both open the same URL.
          </div>
        </div>
      )}

      {message && (
        <div style={{ marginBottom: 12, padding: 10, background: "#fff3cd", borderRadius: 8 }}>
          {message}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 90px)",
          gap: 8,
          marginTop: 12,
        }}
      >
        {board.map((v, i) => (
          <Square
            key={i}
            value={v}
            onClick={() => clickCell(i)}
            disabled={!bothPlayersJoined || !isYourTurn || winner || v !== null}
          />
        ))}
      </div>

      <div style={{ marginTop: 16, fontSize: 13, color: "#555" }}>
        <div>Players in room: {players.length}/2</div>
        <div>Tip: open in 2 tabs to test locally.</div>
      </div>
    </div>
  );
}

function JoinBox({ onJoin }) {
  const [val, setVal] = useState("");
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <input
        placeholder="Room code (e.g. K9D2)"
        value={val}
        onChange={(e) => setVal(e.target.value)}
      />
      <button onClick={() => onJoin(val)}>Join</button>
    </div>
  );
}
