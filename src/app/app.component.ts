// app.component.ts (standalone) — UPDATED: smooth merged progress (browser + server)
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpEventType } from '@angular/common/http';
import { UserServiceService } from './services/user-service.service';
import { v4 as uuidv4 } from 'uuid';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent {
  selectedFiles: File[] = [];
  uploading = false;
  overallProgress = 0;
  results: any[] = [];
  uploadId: string | null = null;
  fileProgressMap: Record<string, number> = {}; 
  sse?: EventSource;
  browserProgress = 0;        // 0..100 for browser->server stage
  serverActive = false;       // becomes true once SSE 'started' arrives
  serverWeight = 0.75;        // weight for server->B2 stage (0.0..1.0)
  get clientWeight() {
    return 1 - this.serverWeight;
  }

  constructor(private uploadService: UserServiceService) {}

  onFilesSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.files) return;
    this.selectedFiles = Array.from(input.files);
    this.results = [];
    this.overallProgress = 0;
    this.browserProgress = 0;
    this.serverActive = false;

    this.fileProgressMap = {};
    for (const f of this.selectedFiles) {
      this.fileProgressMap[f.name] = 0;
    }
  }

  generateUploadId() {
    return 'upload_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
  }

  upload() {
    if (!this.selectedFiles.length) return;
    this.uploading = true;
    this.overallProgress = 0;
    this.browserProgress = 0;
    this.serverActive = false;

    const uploadId = this.generateUploadId();
    this.startSse(uploadId); 

    this.uploadService.uploadFiles(this.selectedFiles, uploadId).subscribe({
      next: (event: any) => {
        if (event.type === HttpEventType.UploadProgress) {
          this.browserProgress = event.total ? Math.round(100 * event.loaded / event.total) : 0;

          if (!this.serverActive) {
            const clientShare = Math.round(this.browserProgress * this.clientWeight);
            this.overallProgress = Math.min(clientShare, 99);
          } else {
            this.updateOverallProgress();
          }

        } else if (event.type === HttpEventType.Response) {
          this.results = event.body.results || [];

          if (!this.serverActive) {
            this.overallProgress = 100;
          }
          this.uploading = false;
        }
      },
      error: err => {
        this.uploading = false;
        this.results = [{ error: err.message }];
        this.stopSse();
      }
    });
  }

  startSse(uploadId: string) {
    this.uploadId = uploadId;
    if (this.sse) this.sse.close();

    this.sse = new EventSource(`http://localhost:4000/events/${uploadId}`);
    this.sse.addEventListener('started', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data); 
        if (d.originalName && this.fileProgressMap.hasOwnProperty(d.originalName)) {
          const prev = this.fileProgressMap[d.originalName] ?? 0;
          delete this.fileProgressMap[d.originalName];
          this.fileProgressMap[d.fileName] = prev;
        } else {
          this.fileProgressMap[d.fileName] = this.fileProgressMap[d.fileName] ?? 0;
        }

        this.serverActive = true;
        this.updateOverallProgress();
      } catch (err) {
        console.warn('Invalid SSE started payload', e.data);
      }
    });

    this.sse.addEventListener('progress', (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        // update per-file percent
        this.fileProgressMap[data.fileName] = data.percent;
        this.updateOverallProgress();
      } catch (err) {
        console.warn('Invalid SSE progress payload', e.data);
      }
    });

    this.sse.addEventListener('done', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data); 
        this.fileProgressMap[d.fileName] = 100;
        this.updateOverallProgress();
      } catch (err) {
        console.warn('Invalid SSE done payload', e.data);
      }
    });

    this.sse.addEventListener('finished', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        for (const k of Object.keys(this.fileProgressMap)) {
          this.fileProgressMap[k] = 100;
        }
        this.updateOverallProgress();
      } catch (err) {
      } finally {
        setTimeout(() => this.stopSse(), 200);
        this.uploading = false;
        this.overallProgress = 100;
      }
    });

    this.sse.onerror = () => {
      console.warn('SSE connection error or closed');
    };
  }

  stopSse() {
    if (this.sse) {
      this.sse.close();
      this.sse = undefined;
    }
    this.uploadId = null;
  }

  updateOverallProgress() {
    const serverKeys = Object.keys(this.fileProgressMap);
    let serverAvg = 0;
    if (serverKeys.length) {
      serverAvg = serverKeys.reduce((acc, k) => acc + (this.fileProgressMap[k] || 0), 0) / serverKeys.length;
    }
    if (this.serverActive && serverKeys.length) {
      const combined = (this.clientWeight * this.browserProgress) + (this.serverWeight * serverAvg);
      this.overallProgress = Math.round(combined);
    } else {
      this.overallProgress = Math.round(this.browserProgress * this.clientWeight);
    }
  }
}
