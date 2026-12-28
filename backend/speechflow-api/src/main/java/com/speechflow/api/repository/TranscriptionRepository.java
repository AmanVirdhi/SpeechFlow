package com.speechflow.api.repository;

import com.speechflow.api.entity.Transcription;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface TranscriptionRepository
        extends JpaRepository<Transcription, Long> {

    List<Transcription> findByOwnerHashOrderByCreatedAtDesc(
            String ownerHash
    );
}