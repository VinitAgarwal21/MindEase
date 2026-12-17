import dotenv from "dotenv";
import connectDB from "../config/db.js";
import { startConsumers } from "./consumer.js";

dotenv.config();
await connectDB();
await startConsumers();
