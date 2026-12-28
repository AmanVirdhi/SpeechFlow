
package com.speechflow.api.controller;

import com.speechflow.api.service.GeminiTokenService;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/gemini")
@CrossOrigin(origins = {
    "http://localhost:5173",
    "https://amanvirdhi.github.io"
})
public class GeminiController {

    private final GeminiTokenService geminiTokenService;

    public GeminiController(GeminiTokenService geminiTokenService) {
        this.geminiTokenService = geminiTokenService;
    }

    @PostMapping("/token")
    public ResponseEntity<Map<String, Object>> generateToken(
            @RequestBody Map<String, String> request) {

        String language = request.getOrDefault("language", "Hinglish");

        Map<String, Object> response =
                geminiTokenService.generateToken(language);

        Map<String, Object> result = new LinkedHashMap<>();

        result.put("token", response.get("name"));

        if (response.get("expireTime") != null) {
            result.put("expireTime", response.get("expireTime"));
        }

        if (response.get("newSessionExpireTime") != null) {
            result.put("newSessionExpireTime",
                    response.get("newSessionExpireTime"));
        }

        return ResponseEntity.ok(result);
    }
}