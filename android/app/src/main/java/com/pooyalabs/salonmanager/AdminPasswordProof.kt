package com.pooyalabs.salonmanager

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Client-side implementation matching the web owner's PBKDF2-SHA256 verifier.
 * The derived key is used only to answer a short-lived HMAC challenge; the
 * password and derived key are never sent to the server.
 */
object AdminPasswordProof {
    private const val ADMIN_PASSWORD_ITERATIONS = 600_000
    private const val HASH_LENGTH_BYTES = 32
    private val HEX = "0123456789abcdef"

    fun createLoginProof(
        password: String,
        username: String,
        challenge: String,
        saltHex: String,
        iterations: Int
    ): String {
        require(iterations == ADMIN_PASSWORD_ITERATIONS) { "تنظیمات امن‌سازی گذرواژه معتبر نیست." }
        require(challenge.matches(Regex("^[0-9a-fA-F]{64}$"))) { "درخواست امن ورود معتبر نیست." }

        val salt = decodeHex(saltHex)
        require(salt.size == 16) { "نمک رمزنگاری‌شده معتبر نیست." }

        val passwordBytes = password.toByteArray(Charsets.UTF_8)
        val derivedKey = try {
            pbkdf2Sha256(passwordBytes, salt, iterations)
        } finally {
            passwordBytes.fill(0)
        }

        return try {
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(derivedKey, "HmacSHA256"))
            encodeHex(mac.doFinal("salon-admin-login-v1:$username:$challenge".toByteArray(Charsets.UTF_8)))
        } finally {
            derivedKey.fill(0)
        }
    }

    private fun pbkdf2Sha256(password: ByteArray, salt: ByteArray, iterations: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(password, "HmacSHA256"))

        // PBKDF2 block index 1, big-endian.
        val firstBlock = ByteArray(salt.size + 4)
        System.arraycopy(salt, 0, firstBlock, 0, salt.size)
        firstBlock[firstBlock.lastIndex] = 1

        var u = mac.doFinal(firstBlock)
        val derived = u.copyOf(HASH_LENGTH_BYTES)
        for (round in 2..iterations) {
            u = mac.doFinal(u)
            for (index in derived.indices) {
                derived[index] = (derived[index].toInt() xor u[index].toInt()).toByte()
            }
        }
        u.fill(0)
        firstBlock.fill(0)
        return derived
    }

    private fun decodeHex(value: String): ByteArray {
        require(value.length % 2 == 0 && value.matches(Regex("^(?:[0-9a-fA-F]{2})+$"))) {
            "اطلاعات رمزنگاری‌شده سرور معتبر نیست."
        }
        return ByteArray(value.length / 2) { index ->
            value.substring(index * 2, index * 2 + 2).toInt(16).toByte()
        }
    }

    private fun encodeHex(value: ByteArray): String = buildString(value.size * 2) {
        value.forEach { byte ->
            val number = byte.toInt() and 0xff
            append(HEX[number ushr 4])
            append(HEX[number and 0x0f])
        }
    }
}
