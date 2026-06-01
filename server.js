const express = require('express');
const { GoogleGenAI } = require('@google/genai');
const path = require('path');
const multer = require('multer');
const officeParser = require('officeparser');

const app = express();
const PORT = 3000;

// PASTIKAN AWALAN ADALAH AIza (A, I kapital, z, a)
const GEMINI_API_KEY = "AIzaSyBwhCB_RnzuIvnAhrane6HE-uBhS3l4do8"; 
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// Konfigurasi kapasitas request (Maksimal dokumen 15MB)
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Menyediakan akses folder public untuk berkas frontend
app.use(express.static(path.join(__dirname, 'public')));

// Mengatur penyimpanan upload file sementara di dalam Memory RAM (Buffer)
const storage = multer.memoryStorage();
const upload = multer({ 
    storage: storage,
    limits: { fileSize: 15 * 1024 * 1024 }
});

// Endpoint Pintar: Bisa menerima File atau Teks Judul Materi
app.post('/api/generate-soal-dokumen', upload.single('dokumen'), async (req, res) => {
    try {
        const { tingkat, mapel, materiTeks, kesulitan, jumlah, sertakanPenjelasan, sertakanMateri } = req.body;
        
        // Array konten untuk dikirim ke Gemini
        let contentsToSend = [];
        let referensiSumber = "";

        // 1. Cek Apakah Guru Mengunggah File atau Menulis Teks
        if (req.file) {
            if (req.file.mimetype === 'application/pdf') {
                // Jika PDF, gunakan metode Multimodal (Ubah ke Base64)
                const pdfBase64 = req.file.buffer.toString('base64');
                contentsToSend.push({
                    inlineData: {
                        mimeType: 'application/pdf',
                        data: pdfBase64
                    }
                });
                referensiSumber = "dokumen PDF lampiran tersebut";
            } else if (req.file.mimetype === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') {
                // Jika PPTX, ekstrak teksnya
                const teksPPTX = await new Promise((resolve, reject) => {
                    officeParser.parseOffice({ input: req.file.buffer, output: (data, err) => {
                        if (err) return reject(err);
                        resolve(data);
                    }});
                });
                contentsToSend.push(`--- TEKS REFERENSI PPTX ---\n${teksPPTX}\n-------------------------`);
                referensiSumber = "teks materi PPTX di atas";
            }
        } else if (materiTeks && materiTeks.trim().length > 0) {
            // Jika tidak ada file, gunakan input teks/judul materi dari formulir
            contentsToSend.push(`--- JUDUL / TOPIK MATERI ---\n${materiTeks}\n---------------------------`);
            referensiSumber = "topik/judul materi yang diberikan di atas";
        } else {
            return res.status(400).json({ success: false, message: "Gagal: Harap unggah file dokumen ATAU isi judul materi teks terlebih dahulu." });
        }

        // 2. Menyusun Instruksi Prompt HOTS yang Dinamis
        let promptUser = `Anda adalah seorang pakar pembuat soal dan penyusun kurikulum pendidikan yang ahli dalam membuat soal berbasis HOTS (Higher Order Thinking Skills).
Tugas Anda adalah membuat ${jumlah} soal pilihan ganda tingkat ${tingkat} untuk mata pelajaran ${mapel}.

PENTING: Anda WAJIB menyusun soal-soal ini secara mendalam dengan berbasis pada ${referensiSumber}.

Kriteria Karakteristik Soal HOTS yang WAJIB Anda ikuti:
1. Tingkat Kesulitan: ${kesulitan}.
2. Menggunakan STIMULUS: Setiap soal harus diawali dengan stimulus konkret (studi kasus, paparan data, skenario logis, atau analisis situasi kontekstual). Pertanyaan tidak boleh langsung bersifat hafalan definisi mentah.
3. Siswa dituntut berpikir tingkat tinggi: Menganalisis (C4) atau Mengevaluasi (C5) stimulus untuk menentukan pilihan jawaban yang tepat.
4. Pilihan jawaban (pilihan A, B, C, D) harus homogen, logis, dan memiliki pengecoh (distraktor) yang berfungsi dengan baik.

Kembalikan hasil akhir respon dalam format JSON murni berbentuk Array of Objects dengan bentuk struktur persis seperti contoh berikut:
[
  {
    "no": 1,
    "pertanyaan": "Konteks atau stimulus cerita diletakkan di sini... \\n\\nBerdasarkan paparan di atas, permasalahan utamanya adalah...",
    "pilihan": ["A. Opsi Jawaban A", "B. Opsi Jawaban B", "C. Opsi Jawaban C", "D. Opsi Jawaban D"],
    "kunci_jawaban": "A"`;
        
        if (sertakanPenjelasan === 'true') {
            promptUser += `,\n    "penjelasan": "Hubungkan logika analisis dari stimulus untuk menjelaskan mengapa pilihan jawaban tersebut benar..."`;
        }
        
        promptUser += `\n  }\n]`;

        if (sertakanMateri === 'true') {
            promptUser += `\n\nDi bagian paling akhir luar array soal, berikan ringkasan materi penting atau rangkuman edukatif terkait topik tersebut ke dalam objek kunci bernama "materi_terkait". Sehingga susunan luar JSON-nya menjadi: { "soal": [...], "materi_terkait": "teks ringkasan materi..." }`;
        } else {
            promptUser += `\n\nSusunan luar struktur JSON-nya langsung berbentuk objek seperti ini: { "soal": [...] }`;
        }

        // Gabungkan teks instruksi ke dalam array pengiriman
        contentsToSend.push(promptUser);

        // 3. Eksekusi ke Gemini API
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: contentsToSend,
            config: { 
                responseMimeType: 'application/json'
            }
        });

        const resultText = response.text;
        const dataJson = JSON.parse(resultText);
        
        res.json({ success: true, data: dataJson });

    } catch (error) {
        console.error("Deteksi Error Sistem:", error);
        res.status(500).json({ success: false, message: "Terjadi gangguan sistem internal atau gagal memhubung ke server Gemini API. Periksa kembali validitas API Key Anda." });
    }
});

app.listen(PORT, () => {
    console.log(`Server berjalan aktif di http://localhost:${PORT}`);
});