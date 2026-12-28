package com.speechflow.api.controller;

import com.speechflow.api.entity.Transcription;
import com.speechflow.api.service.TranscriptionService;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@CrossOrigin(origins = {
    "http://localhost:5173",
    "https://amanvirdhi.github.io"
})
@RequestMapping("/api/transcriptions")
public class TranscriptionController {

    private final TranscriptionService transcriptionService;

    public TranscriptionController(
            TranscriptionService transcriptionService) {

        this.transcriptionService = transcriptionService;
    }

    // SAVE TRANSCRIPTION
    @PostMapping
    public ResponseEntity<Transcription> createTranscription(
            @RequestHeader("X-History-Key") String historyKey,
            @RequestBody Transcription transcription) {

        Transcription saved =
                transcriptionService.createTranscription(
                        transcription, historyKey);

        return ResponseEntity
                .status(HttpStatus.CREATED)
                .body(saved);
    }

    // GET TRANSCRIPTION HISTORY
    @GetMapping
    public ResponseEntity<List<Transcription>> getHistory(
            @RequestHeader("X-History-Key") String historyKey) {

        return ResponseEntity.ok(
                transcriptionService
                        .getTranscriptionHistory(historyKey)
        );
    }
}