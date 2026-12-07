/** What `fs:stat` and `files.stat` report about a path. */
export type PathStat = {
  size: number
  isDirectory: boolean
  mtime: number
  /** Permission bits (`mode & 0o777`); hosts that predate it omit it. */
  mode?: number
  /** Resolved local path when the caller supplied a home-relative path. */
  resolvedPath?: string
}
