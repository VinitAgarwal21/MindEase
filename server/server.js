import dotenv from "dotenv";
import connectDB from "./config/db.js";
import express, { urlencoded } from "express"
import cookieParser from "cookie-parser";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import authRoutes from "./routes/authRoutes.js";
import journalRoutes from "./routes/journalRoutes.js";
import therapistRoutes from "./routes/therapistRoutes.js";
import appointmentRoutes from "./routes/appointmentRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import healthRoutes from "./routes/healthRoutes.js";
import { connectProducer, publish } from "./kafka/producer.js";
import { TOPICS } from "./kafka/topics.js";

import { createServer } from "http";
import { Server } from "socket.io";
import Message from "./models/Message.js";

dotenv.config({});
await connectDB();
await connectProducer();

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    maxHttpBufferSize: 1e7 // 10MB
});

// Configuring CORS
const corsOptions = {
    origin: '*',
    credentials: true
}
app.use(cors(corsOptions));

//middlewares
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use(urlencoded({ extended: true, limit: "10mb" }));
app.use(clerkMiddleware());

const PORT = process.env.PORT || 5000;

app.use("/api/auth", authRoutes);
app.use("/api/journals", journalRoutes);
app.use("/api/therapists", therapistRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/users", userRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/chat", chatRoutes);
app.use(healthRoutes);

app.get('/', (req, res) => {
    res.send('Welcome')
})

// Socket.io logic
io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    socket.on("join_room", (room) => {
        socket.join(room);
        console.log(`User ${socket.id} joined room: ${room}`);
    });

    socket.on("send_message", async (data) => {
        const { sender, receiver, message, room, fileUrl, fileType, fileName } = data;

        try {
            const newMessage = new Message({
                sender,
                receiver,
                message,
                room,
                fileUrl,
                fileType,
                fileName
            });
            await newMessage.save();
            publish(TOPICS.CHAT, {
                id: newMessage._id.toString(),
                room,
                sender,
                receiver,
            }).catch(() => {});

            // Broadcast the message to the room
            io.to(room).emit("receive_message", newMessage);
        } catch (error) {
            console.error("Error saving message:", error);
        }
    });

    // ── WebRTC Call Signaling ──────────────────────────────────

    // Caller initiates a call to the other person in the room
    socket.on("call_user", ({ room, callType, callerId, callerName, callerAvatar }) => {
        console.log(`Call initiated in room ${room} by ${callerId} [${callType}]`);
        // Broadcast to everyone ELSE in the room
        socket.to(room).emit("incoming_call", { room, callType, callerId, callerName, callerAvatar });
    });

    // Callee accepts the call
    socket.on("call_accepted", ({ room, calleeId }) => {
        console.log(`Call accepted in room ${room} by ${calleeId}`);
        socket.to(room).emit("call_accepted", { calleeId });
    });

    // Callee rejects the call
    socket.on("call_rejected", ({ room }) => {
        console.log(`Call rejected in room ${room}`);
        socket.to(room).emit("call_rejected");
    });

    // Either party ends the call
    socket.on("call_ended", ({ room }) => {
        console.log(`Call ended in room ${room}`);
        socket.to(room).emit("call_ended");
    });

    // Relay WebRTC signaling data (offer, answer, ICE candidates)
    socket.on("webrtc_signal", ({ room, signal }) => {
        socket.to(room).emit("webrtc_signal", { signal });
    });

    socket.on("disconnect", () => {
        console.log("User disconnected:", socket.id);
    });
});

httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at port ${PORT}`)
})