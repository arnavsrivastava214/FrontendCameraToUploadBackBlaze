import { Injectable } from '@angular/core';
import { HttpClient, HttpEvent, HttpRequest } from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class UserServiceService {

  private baseUrl = 'http://localhost:4000';  // backend URL

  constructor(private http: HttpClient) {}
  
  uploadFiles(files: File[], uploadId: string): Observable<HttpEvent<any>> {
    const form = new FormData();
    files.forEach(f => form.append('files', f, f.name));
  
    const req = new HttpRequest(
      'POST',
      `${this.baseUrl}/api/upload?uploadId=${uploadId}`,
      form,
      { reportProgress: true }
    );
  
    return this.http.request(req);
  }
  
  

}
