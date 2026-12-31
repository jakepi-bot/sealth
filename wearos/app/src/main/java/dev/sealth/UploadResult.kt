package dev.sealth

sealed class UploadResult {
    data class Accepted(val code: Int) : UploadResult()
    data class Rejected(val code: Int, val body: String) : UploadResult()
    data class SkippedTooSmall(val bytes: Long) : UploadResult()
    data class Retryable(val error: String) : UploadResult()
}
