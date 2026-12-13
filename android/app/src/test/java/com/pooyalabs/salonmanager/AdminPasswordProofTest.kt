package com.pooyalabs.salonmanager

import org.junit.Assert.assertEquals
import org.junit.Test

class AdminPasswordProofTest {
    @Test
    fun proofMatchesTheSharedBrowserAndWorkerScramVector() {
        val proof = AdminPasswordProof.createLoginProof(
            password = "48273915",
            username = "shayan",
            challenge = "a1".repeat(32),
            saltHex = "0102030405060708090a0b0c0d0e0f10",
            iterations = 600_000
        )

        assertEquals(
            "5351757de4b1393a61b03ef96b42bd8128afce87899e61624650c20a047adc32",
            proof
        )
    }
}
