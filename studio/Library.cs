// A single user-bound encrypted snapshot. Never put recorded fields or selectors
// in index responses, filenames, history entries or plaintext staging files.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace LocalPilotStudio
{
    internal sealed class Library
    {
        private const int MaxBytes = 32 * 1024 * 1024;
        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
        private static readonly byte[] Purpose = Encoding.UTF8.GetBytes("LocalPilot.Studio.Library.v1");
        private static readonly string[] Starters = { "worklog", "math", "note" };
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = MaxBytes, RecursionLimit = 20 };
        private readonly string directory, path;

        private sealed class Entry
        {
            public string id, name, app, created, last, raw;
            public int count;
        }

        private sealed class Event
        {
            public string name, app, at;
            public bool ok;
            public int count;
        }

        private sealed class Snapshot
        {
            public int version = 1;
            public List<Entry> saved = new List<Entry>();
            public List<string> stars = new List<string>();
            public List<Event> history = new List<Event>();
        }

        public Library(string directory)
        {
            if (String.IsNullOrWhiteSpace(directory) || directory.StartsWith(@"\\") || !Path.IsPathRooted(directory))
                throw new InvalidOperationException("Use a data folder on this PC.");
            this.directory = Path.GetFullPath(directory).TrimEnd('\\');
            if (this.directory.Length < 4 || this.directory.IndexOf(':', 2) >= 0)
                throw new InvalidOperationException("Select a project data folder.");
            path = Path.Combine(this.directory, "routines.dpapi");
            CheckFolder();
            Directory.CreateDirectory(this.directory);
            CheckFolder();
        }

        private void CheckFolder()
        {
            for (DirectoryInfo d = new DirectoryInfo(directory); d != null; d = d.Parent)
                if (d.Exists && (d.Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("Linked data folders are unsupported.");
            if (File.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Linked libraries are unsupported.");
        }

        private Snapshot Load()
        {
            if (!File.Exists(path)) return new Snapshot();
            byte[] clear = null;
            try
            {
                var size = new FileInfo(path).Length;
                if (size < 1 || size > MaxBytes) throw new InvalidDataException();
                clear = ProtectedData.Unprotect(File.ReadAllBytes(path), Purpose, DataProtectionScope.CurrentUser);
                var data = json.Deserialize<Snapshot>(Utf8.GetString(clear));
                if (data == null || data.version != 1 || data.saved == null || data.stars == null || data.history == null)
                    throw new InvalidDataException();
                return data;
            }
            catch (Exception)
            {
                throw new InvalidOperationException("This Windows account could not read the library. The file has been preserved.");
            }
            finally { if (clear != null) Array.Clear(clear, 0, clear.Length); }
        }

        private void Commit(Snapshot data)
        {
            var clear = Utf8.GetBytes(json.Serialize(data));
            byte[] bytes;
            try { bytes = ProtectedData.Protect(clear, Purpose, DataProtectionScope.CurrentUser); }
            finally { Array.Clear(clear, 0, clear.Length); }
            if (bytes.Length > MaxBytes) throw new InvalidOperationException("Library storage limit reached.");
            var temp = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
            bool created = false;
            try
            {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None,
                    16384, FileOptions.WriteThrough))
                {
                    created = true;
                    file.Write(bytes, 0, bytes.Length);
                    file.Flush(true);
                }
                CheckFolder();
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
                created = false;
            }
            finally
            {
                if (created) File.Delete(temp);
            }
        }

        // Reload inside the lock, so separate Studio windows cannot silently
        // discard each other's writes. Failed mutations are never cached.
        private T Access<T>(bool write, Func<Snapshot,T> action)
        {
            using (var gate = new Mutex(false, @"Local\LocalPilot_Studio_Library_v1"))
            {
                bool acquired;
                try { acquired = gate.WaitOne(3000); }
                catch (AbandonedMutexException) { acquired = true; }
                if (!acquired) throw new InvalidOperationException("Another window is updating your routines.");
                try
                {
                    CheckFolder();
                    var snapshot = Load();
                    T result = action(snapshot);
                    if (write) Commit(snapshot);
                    return result;
                }
                finally { gate.ReleaseMutex(); }
            }
        }

        private static string Timestamp()
        {
            return DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
        }

        private static string Label(string value, bool isApp)
        {
            string trimmed = (value ?? "").Trim().Normalize(NormalizationForm.FormC);
            if (trimmed.Length == 0 || trimmed.Length > (isApp ? 255 : 80) ||
                value.Any(c => Char.IsControl(c) || (c >= '\u202a' && c <= '\u202e') ||
                    (c >= '\u2066' && c <= '\u2069') || c == '\u2028' || c == '\u2029') ||
                (isApp && (trimmed == "." || trimmed == ".." || trimmed.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)))
                throw new InvalidOperationException(isApp ? "Invalid app name." : "Enter a one-line routine name of up to 80 characters.");
            return trimmed;
        }

        private static Entry Find(Snapshot state, string id)
        {
            var row = state.saved.FirstOrDefault(e => e.id == id);
            if (row == null) throw new InvalidOperationException("Routine no longer available.");
            return row;
        }

        private static string Unique(Snapshot state, string name, string skip)
        {
            string clean = Label(name, false);
            if (state.saved.Any(row => row.id != skip && String.Equals(row.name, clean, StringComparison.OrdinalIgnoreCase)))
                throw new InvalidOperationException("A routine with this name already exists.");
            return clean;
        }

        public object State()
        {
            return Access<object>(false, s => new {
                saved = s.saved.Select(e => new { e.id, e.name, e.app, e.count, e.created, e.last }).ToArray(),
                stars = s.stars.ToArray(),
                history = s.history.Select(e => new { e.name, e.app, e.at, e.ok, e.count }).ToArray()
            });
        }

        public string Read(string id) { return Access(false, s => Find(s, id).raw); }
        public string Name(string id) { return Access(false, s => Find(s, id).name); }

        public string Save(string name, string raw)
        {
            return Access(true, s => {
                string clean = Unique(s, name, null);
                object app, steps;
                Dictionary<string,object> row;
                try
                {
                    if (String.IsNullOrWhiteSpace(raw) || raw.Length > 1000000) throw new InvalidDataException();
                    row = json.DeserializeObject(raw) as Dictionary<string,object>;
                }
                catch (Exception) { throw new InvalidOperationException("Could not read this recording."); }
                if (row == null || !row.TryGetValue("app", out app) || !(app is string) ||
                    !row.TryGetValue("steps", out steps) || !(steps is IList))
                    throw new InvalidOperationException("Recording is missing its app or steps.");
                var list = (IList)steps;
                if (list.Count < 1 || list.Count > 200 || list.Cast<object>().Any(step => !(step is Dictionary<string,object>)))
                    throw new InvalidOperationException("Record between 1 and 200 supported steps.");
                var id = Guid.NewGuid().ToString("N");
                s.saved.Insert(0, new Entry { id = id, name = clean, app = Label((string)app, true),
                    count = list.Count, created = Timestamp(), raw = raw });
                return id;
            });
        }

        public void Rename(string id, string name)
        {
            Access(true, s => { Find(s, id).name = Unique(s, name, id); return true; });
        }

        public void Remove(string id)
        {
            Access(true, s => { s.saved.Remove(Find(s,id)); s.stars.Remove(id); return true; });
        }

        public void Star(string id)
        {
            Access(true, s => {
                if (!Starters.Contains(id)) Find(s,id);
                if (!s.stars.Remove(id)) s.stars.Add(id);
                return true;
            });
        }

        public void Log(string name, string app, bool ok, int count)
        {
            // Caller supplies a short display label, never the command or input text.
            Access(true, s => {
                if (count < 0) throw new InvalidOperationException("Invalid action count.");
                string label = Label(name, false);
                string now = Timestamp();
                var item = s.saved.FirstOrDefault(e => String.Equals(e.name, label, StringComparison.OrdinalIgnoreCase));
                if (item != null) item.last = now;
                s.history.Insert(0, new Event { name = label, app = Label(app, true), at = now, ok = ok, count = count });
                if (s.history.Count > 100) s.history.RemoveRange(100, s.history.Count - 100);
                return true;
            });
        }

        public void ClearHistory()
        {
            Access(true, s => {
                s.history.Clear();
                foreach (var item in s.saved) item.last = null;
                return true;
            });
        }
    }
}
