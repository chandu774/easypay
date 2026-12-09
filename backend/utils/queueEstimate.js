const MAX_SAMPLE_DURATION_SECONDS = 6 * 60 * 60

function medianCompletedDurationSeconds(completedJobs) {
  const durations = completedJobs
    .map((job) => {
      const submittedAt = new Date(job.submittedAt).getTime()
      const completedAt = new Date(job.completedAt).getTime()
      return (completedAt - submittedAt) / 1000
    })
    .filter((duration) => Number.isFinite(duration) && duration > 0 && duration <= MAX_SAMPLE_DURATION_SECONDS)
    .sort((left, right) => left - right)

  if (!durations.length) return null
  const middle = Math.floor(durations.length / 2)
  return durations.length % 2
    ? durations[middle]
    : (durations[middle - 1] + durations[middle]) / 2
}

function estimateCompletionMinutes({ queuePosition, activeJobCount, completedJobs, queuePaused }) {
  if (queuePaused || !Number.isInteger(queuePosition) || queuePosition < 1) return null

  const typicalDurationSeconds = medianCompletedDurationSeconds(completedJobs)
  if (typicalDurationSeconds === null) return null

  return Math.max(1, Math.ceil(
    ((queuePosition + Math.max(0, activeJobCount)) * typicalDurationSeconds) / 60,
  ))
}

module.exports = { estimateCompletionMinutes, medianCompletedDurationSeconds }
