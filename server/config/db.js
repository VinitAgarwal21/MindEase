import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

const connectDB = async () => {
    const mongoUri = process.env.MONGO_URI || "mongodb://localhost:27017/mental-health-app";
    const attempts = Number(process.env.MONGO_CONNECT_RETRIES || 12);

    for (let i = 1; i <= attempts; i += 1) {
        try {
            const conn = await mongoose.connect(mongoUri);
            console.log(`MongoDB connected: ${conn.connection.host}`);
            return conn;
        } catch (err) {
            console.error(`MongoDB connection attempt ${i}/${attempts} failed:`, err.message);
            if (i === attempts) {
                process.exit(1);
            }
            await new Promise((resolve) => setTimeout(resolve, 3000));
        }
    }
};

export default connectDB;
