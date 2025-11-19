// app.component.ts (standalone)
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

  constructor(private uploadService: UserServiceService) {}

  onFilesSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.files) return;
    this.selectedFiles = Array.from(input.files);
    this.results = [];
    this.overallProgress = 0;
  
    // initialize progress map for all selected files using client-file-names as temporary keys
    this.fileProgressMap = {};
    for (const f of this.selectedFiles) {
      // use the client filename as a temporary key until server sends serverFileName
      this.fileProgressMap[f.name] = 0;
    }
  }
  

  generateUploadId() {
    return 'upload_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
  }
  

  upload() {
    if (!this.selectedFiles.length) return;
    this.uploading = true;
  
    const uploadId = this.generateUploadId();   
    this.startSse(uploadId);                    // open SSE stream
  
    this.uploadService.uploadFiles(this.selectedFiles, uploadId).subscribe({
      next: (event: any) => {
        if (event.type === HttpEventType.UploadProgress) {
          this.overallProgress = event.total ? Math.round(100 * event.loaded / event.total) : 0;
        } else if (event.type === HttpEventType.Response) {
          this.uploading = false;
          this.results = event.body.results || [];
          this.overallProgress = 100;
          this.stopSse();      // close SSE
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
  
    // server sends { fileName, originalName } on 'started' - map server name to original name
    this.sse.addEventListener('started', (e: MessageEvent) => {
      const d = JSON.parse(e.data); // { fileName, originalName }
      // ensure we have an entry for this file (if client used originalName as temp key)
      // remove temp key (originalName) and replace with server fileName
      if (d.originalName && this.fileProgressMap.hasOwnProperty(d.originalName)) {
        // move percent value from originalName to server fileName
        const prev = this.fileProgressMap[d.originalName] ?? 0;
        delete this.fileProgressMap[d.originalName];
        this.fileProgressMap[d.fileName] = prev;
      } else {
        // otherwise just ensure server-key exists
        this.fileProgressMap[d.fileName] = this.fileProgressMap[d.fileName] ?? 0;
      }
      this.updateOverallProgress();
    });
  
    // progress events: { fileName, percent, loaded, total }
    this.sse.addEventListener('progress', (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        // set percent for server file name
        this.fileProgressMap[data.fileName] = data.percent;
        this.updateOverallProgress();
      } catch (err) {
        console.warn('Invalid SSE progress payload', e.data);
      }
    });
  
    this.sse.addEventListener('done', (e: MessageEvent) => {
      const d = JSON.parse(e.data); // { fileName, url }
      this.fileProgressMap[d.fileName] = 100;
      this.updateOverallProgress();
    });
  
    this.sse.onerror = () => {
      console.warn('SSE connection error or closed');
    };
  }
  
  
  // Stop SSE connection
  stopSse() {
    if (this.sse) {
      this.sse.close();
      this.sse = undefined;
    }
    this.uploadId = null;
    this.fileProgressMap = {};
  }
  
  updateOverallProgress() {
    const keys = Object.keys(this.fileProgressMap);
    if (keys.length === 0) {
      this.overallProgress = 0;
      return;
    }
    const sum = keys.reduce((acc, k) => acc + (this.fileProgressMap[k] || 0), 0);
    this.overallProgress = Math.round(sum / keys.length);
  }
  
  
  
}
