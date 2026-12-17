import crypto from "crypto";
import dotenv from "dotenv";
dotenv.config({ path: "c:/Users/vinit/Desktop/MindEase/MindEase/server/.env" });

const secret = process.env.RAZORPAY_KEY_SECRET;
console.log("Secret length:", secret.length, "Secret:", secret);

const razorpay_order_id = "order_O4u3P2s";
const razorpay_payment_id = "pay_O4u3P2s";

const expectedSignature = crypto
  .createHmac("sha256", secret)
  .update(`${razorpay_order_id}|${razorpay_payment_id}`)
  .digest("hex");

console.log("Signature:", expectedSignature);
