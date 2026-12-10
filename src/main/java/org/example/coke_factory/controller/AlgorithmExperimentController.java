package org.example.coke_factory.controller;

import org.example.coke_factory.dto.ApiResponse;
import org.springframework.web.bind.annotation.*;
import ru.evraz.koks.sim.planner.AlgorithmExperiment;

/** Lab-only endpoint; no live state, schedule, audit log or database writes. */
@RestController
@RequestMapping("/api/v1/experiments")
public class AlgorithmExperimentController {
    @PostMapping("/algorithms")
    public ApiResponse<AlgorithmExperiment.Result> compare(@RequestParam(name = "failureMin", defaultValue = "60") int failureMin) {
        if (failureMin != 30 && failureMin != 60 && failureMin != 120)
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,
                    "failureMin must be 30, 60 or 120");
        return ApiResponse.ok(AlgorithmExperiment.run(failureMin));
    }
}
