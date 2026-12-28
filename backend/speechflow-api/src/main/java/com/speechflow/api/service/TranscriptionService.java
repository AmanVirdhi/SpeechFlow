package com.speechflow.api.service;

import com.speechflow.api.entity.Transcription;
import com.speechflow.api.repository.TranscriptionRepository;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.HexFormat;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

@Service
@Transactional
public class TranscriptionService {

    private final TranscriptionRepository transcriptionRepository;

    public TranscriptionService(
            TranscriptionRepository transcriptionRepository) {

        this.transcriptionRepository = transcriptionRepository;
    }

    // CREATE - Save transcription
    public Transcription createTranscription(
            Transcription transcription, String historyKey) {

        Transcription record = new Transcription();

        record.setTitle(transcription.getTitle());
        record.setContent(transcription.getContent());
        record.setLanguage(transcription.getLanguage());
        record.setDuration(transcription.getDuration());
        record.setOwnerHash(hashKey(historyKey));

        return transcriptionRepository.save(record);
    }

    // READ - Get browser-specific history
    @Transactional(readOnly = true)
    public List<Transcription> getTranscriptionHistory(
            String historyKey) {

        return transcriptionRepository
                .findByOwnerHashOrderByCreatedAtDesc(
                        hashKey(historyKey)
                );
    }

    // Generate SHA-256 hash
    private String hashKey(String historyKey) {

        if (historyKey == null ||
                !historyKey.matches("[a-f0-9]{64}")) {

            throw new ResponseStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "Invalid history key"
            );
        }

        try {
            byte[] hash = MessageDigest
                    .getInstance("SHA-256")
                    .digest(historyKey.getBytes(
                            StandardCharsets.UTF_8));

            return HexFormat.of().formatHex(hash);

        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}