const express = require("express");
const mqtt = require("mqtt");
const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const app = express();
const PORT = 3050; // Port web yang akan dijalankan di VPS

// ================= SETUP DATABASE SQLITE =================
const db = new sqlite3.Database("./sensor_data.db", (err) => {
  if (err) console.error("Gagal membuka database:", err.message);
  else console.log("Terhubung ke database SQLite (sensor_data.db).");
});

db.run(`
  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp DATETIME DEFAULT (datetime('now', 'localtime')),
    temperature REAL,
    humidity REAL,
    co2_ppm REAL,
    adc_raw INTEGER,
    light_pct INTEGER,
    light_raw INTEGER
  )
`);

// ================= KONEKSI KE HIVEMQ CLOUD =================
const mqttOptions = {
  host: "35a31a7b9d3d48e087efe47ed429ef4b.s1.eu.hivemq.cloud",
  port: 8883,
  protocol: "mqtts",
  username: "tekmes",
  password: "sensor suhu",
};

const topic = "tekmes/iot/sensor_data";
const mqttClient = mqtt.connect(mqttOptions);

mqttClient.on("connect", () => {
  console.log("Backend berhasil terhubung ke HiveMQ Cloud!");
  mqttClient.subscribe(topic, (err) => {
    if (!err) console.log(`Berlangganan ke topik: ${topic}`);
  });
});

mqttClient.on("error", (err) => {
  console.error("MQTT Error:", err);
});

// Simpan otomatis ke database setiap ada pesan masuk dari ESP32
mqttClient.on("message", (topic, message) => {
  try {
    const data = JSON.parse(message.toString());
    const sql = `INSERT INTO logs (temperature, humidity, co2_ppm, adc_raw, light_pct, light_raw) VALUES (?, ?, ?, ?, ?, ?)`;
    db.run(
      sql,
      [
        data.temperature,
        data.humidity,
        data.co2_ppm,
        data.adc_raw,
        data.light_pct,
        data.light_raw,
      ],
      function (err) {
        if (err) console.error("DB Insert Error:", err.message);
        else
          console.log(
            `[SAVED ID:${this.lastID}] Temp:${data.temperature}°C | CO2:${data.co2_ppm}ppm`,
          );
      },
    );
  } catch (e) {
    console.error("Format JSON tidak valid:", message.toString());
  }
});

// ================= ENDPOINT WEB & API =================
app.use(express.static(path.join(__dirname, "public")));

// API untuk mengambil 30 data terbaru (untuk grafik & kartu live)
app.get("/api/latest", (req, res) => {
  db.all(`SELECT * FROM logs ORDER BY id DESC LIMIT 30`, [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows.reverse()); // Urutkan dari lama ke baru untuk grafik
  });
});

// API untuk Download Seluruh Data Mentah dalam Bentuk CSV
app.get("/api/export-csv", (req, res) => {
  db.all(`SELECT * FROM logs ORDER BY id ASC`, [], (err, rows) => {
    if (err) return res.status(500).send("Gagal mengambil data database.");

    // Header CSV
    let csv =
      "ID,Timestamp,Temperature_C,Humidity_Pct,CO2_PPM,MQ135_ADC_Raw,Light_Pct,Light_Digital_Raw\n";

    // Baris Data
    rows.forEach((r) => {
      csv += `${r.id},"${r.timestamp}",${r.temperature},${r.humidity},${r.co2_ppm},${r.adc_raw},${r.light_pct},${r.light_raw}\n`;
    });

    const filename = `sensor_raw_data_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Web Dashboard berjalan di http://0.0.0.0:${PORT}`);
});
