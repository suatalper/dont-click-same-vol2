const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const gameLogic = require('./gameLogic');

const app = express();
app.use(cors({
  origin: ["https://dontclickame.vercel.app", "http://localhost:4321"]
}));

app.get('/health', (req, res) => res.send('OK'));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ["https://dontclickame.vercel.app", "http://localhost:4321"],
    methods: ["GET", "POST"]
  }
});

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);
  gameLogic.handleConnection(io, socket);

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    gameLogic.handleDisconnect(io, socket);
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Socket.IO Server running on port ${PORT}`);
});
