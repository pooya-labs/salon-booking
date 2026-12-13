package com.pooyalabs.salonmanager

import com.pooyalabs.salonmanager.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiException(message: String, val status: Int = 0) : IOException(message)

/** Direct native client for the Cloudflare Worker API. */
class SalonApi(
    private val apiBaseUrl: String = BuildConfig.API_BASE_URL,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()
) {
    fun call(sessionId: String, path: String, method: String = "GET", payload: JSONObject? = null): JSONObject {
        require(path.startsWith("/api/")) { "مسیر درخواست معتبر نیست." }
        if (apiBaseUrl.isBlank()) throw ApiException("آدرس API کلاودفلر تنظیم نشده است.")

        val url = apiBaseUrl.trimEnd('/') + path
        val builder = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("X-Salon-Session-Id", sessionId)

        if (payload != null) {
            builder.header("Content-Type", "application/json")
        }
        val requestBody = if (method.uppercase() in setOf("GET", "HEAD")) null
            else (payload?.toString() ?: "{}").toRequestBody("application/json; charset=utf-8".toMediaType())
        builder.method(method.uppercase(), requestBody)

        client.newCall(builder.build()).execute().use { response ->
            val responseText = response.body?.string().orEmpty()
            val body = try { JSONObject(responseText) } catch (_: Exception) {
                throw ApiException("پاسخ سرور قابل خواندن نیست.", response.code)
            }
            if (!response.isSuccessful || body.optBoolean("ok") == false) {
                throw ApiException(body.optString("message").ifBlank { "درخواست انجام نشد." }, response.code)
            }
            return body
        }
    }

    fun get(session: String, path: String) = call(session, path)
    fun post(session: String, path: String, body: JSONObject) = call(session, path, "POST", body)
    fun put(session: String, path: String, body: JSONObject) = call(session, path, "PUT", body)
    fun patch(session: String, path: String, body: JSONObject) = call(session, path, "PATCH", body)
    fun delete(session: String, path: String) = call(session, path, "DELETE")
}
