const express = require("express");
const { MongoClient, ObjectId } = require("mongodb");
const dotenv = require("dotenv");
const admin = require("firebase-admin");
const cors = require("cors");

dotenv.config();
const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: ["http://localhost:5173",],
  credentials: true
}));
app.use(express.json());

// Firebase Admin SDK
const serviceAccount = require("./admin-key.json");
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// MongoDB
const client = new MongoClient(process.env.MONGODB_URI);

// Middleware to verify Firebase token
const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized: No token provided" });
  }
  const idToken = authHeader.split(" ")[1];
  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.firebaseUser = decodedToken;
    next();
  } catch (error) {
    return res.status(401).json({ message: "Unauthorized: Invalid token" });
  }
};

async function run() {
  try {
    await client.connect();
    const db = client.db("Garden");
    const tipsCollection = db.collection("tips");
    const gardenersCollection = db.collection("gardeners");
    const usersCollection = db.collection("users");

    const verifyAdmin = async (req, res, next) => {
      const user = await usersCollection.findOne({ email: req.firebaseUser.email });
      if (user?.role === "admin") return next();
      return res.status(403).send({ msg: "Unauthorized" });
    };

    // ✅ Routes

    app.get("/", (req, res) => res.send({ msg: "Gardening Hub Server Running 🎉" }));

    // --- Tips CRUD ---
    app.post("/tips", verifyFirebaseToken, async (req, res) => {
      const { title, plantType, difficulty, description, image, category, availability } = req.body;
      if (!title || !plantType || !category) return res.status(400).json({ message: "Missing required fields" });

      const tipData = {
        title,
        plantType,
        difficulty,
        description,
        image,
        category,
        availability: availability ?? "public",
        userEmail: req.firebaseUser.email,
        userName: req.firebaseUser.name || "Anonymous",
        totalLiked: 0,
        status: "public",
        createdAt: new Date(),
      };

      try {
        const result = await tipsCollection.insertOne(tipData);
        res.status(201).json({ message: "Tip added successfully", result });
      } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Server error" });
      }
    });
app.get("/tips", async (req, res) => {
  try {
    const query = { status: "public" };
    const tips = await tipsCollection.find(query).toArray();
    const tipsSafe = tips.map(tip => ({ ...tip, _id: tip._id.toString() }));
    res.status(200).json(tipsSafe); // Always send array
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});
// app.get("/tips", async (req, res) => {
// 			const cursor = await tipsCollection.find().toArray();
// 			res.send(cursor);})


    app.get("/tips/:id", verifyFirebaseToken, async (req, res) => {
      const tip = await tipsCollection.findOne({ _id: new ObjectId(req.params.id) });
      if (!tip) return res.status(404).json({ message: "Tip not found" });
      res.json(tip);
    });

    app.put("/tips/:id", verifyFirebaseToken, async (req, res) => {
      const id = req.params.id;
      const updatedTip = req.body;
      const tip = await tipsCollection.findOne({ _id: new ObjectId(id) });

      if (!tip) return res.status(404).json({ message: "Tip not found" });
      if (tip.userEmail !== req.firebaseUser.email) return res.status(403).json({ message: "Forbidden" });

      const result = await tipsCollection.updateOne({ _id: new ObjectId(id) }, { $set: updatedTip });
      res.json({ message: "Tip updated", result });
    });

    app.delete("/tips/:id", verifyFirebaseToken, async (req, res) => {
      const id = req.params.id;
      const tip = await tipsCollection.findOne({ _id: new ObjectId(id) });

      if (!tip) return res.status(404).json({ message: "Tip not found" });
      if (tip.userEmail !== req.firebaseUser.email) return res.status(403).json({ message: "Forbidden" });

      await tipsCollection.deleteOne({ _id: new ObjectId(id) });
      res.json({ message: "Tip deleted" });
    });

    // --- Like Tip ---
    app.post("/tips/:id/like", verifyFirebaseToken, async (req, res) => {
      const id = req.params.id;
      const result = await tipsCollection.updateOne({ _id: new ObjectId(id) }, { $inc: { totalLiked: 1 } });
      res.json({ message: "Tip liked", result });
    });

    // --- Gardeners ---
    app.post("/gardeners", verifyFirebaseToken, verifyAdmin, async (req, res) => {
      const gardenerData = req.body;
      const result = await gardenersCollection.insertOne(gardenerData);
      res.json({ message: "Gardener added", result });
    });

    app.get("/gardeners", async (req, res) => {
      const gardeners = await gardenersCollection.find().toArray();
      res.json(gardeners);
    });

    app.get("/featured-gardeners", async (req, res) => {
      const gardeners = await gardenersCollection.find({ status: "active" }).limit(6).toArray();
      res.json(gardeners);
    });

    // --- Users ---
    app.post("/users", async (req, res) => {
      const { email, role } = req.body;
      if (!email) return res.status(400).json({ message: "Email is required" });

      const existingUser = await usersCollection.findOne({ email });
      if (existingUser) return res.status(200).json({ message: "User already exists" });

      const result = await usersCollection.insertOne({ email, role: role ?? "user" });
      res.json(result);
    });

    console.log("✅ MongoDB connected");
  } catch (err) {
    console.error("❌ Error connecting to MongoDB:", err);
  }
}

run().catch(console.dir);

app.listen(PORT, () => console.log(`🚀 Gardening Hub server running on http://localhost:${PORT}`));

