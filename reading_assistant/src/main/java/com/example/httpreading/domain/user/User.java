
package com.example.httpreading.domain.user;

import java.time.LocalDateTime;

import jakarta.persistence.*;


@Entity
@Table(name="user")
public class User {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long Id;

    private String username;

    @Column(name = "password_hash")
    private String passwordHash;

    @Column(name = "created_at")
    private LocalDateTime createTime;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", length = 20)
    private UserRole role = UserRole.USER;

    public Long getId(){
        return Id;
    }
    
    public void setId(Long ID){
        this.Id = ID;
    }

    public String getUsername(){
        return username;
    }
    
    public void setUsername(String username){
        this.username = username;
    }

    public String getPasswordHash(){
        return passwordHash;
    }
    
    public void setPasswordHash(String passwordHash){
        this.passwordHash = passwordHash;
    }

    public LocalDateTime getCreateTime(){
        return createTime;
    }
    
    public void setCreateTime(LocalDateTime createTime){
        this.createTime = createTime;
    }

    public UserRole getRole() {
        return role != null ? role : UserRole.USER;
    }

    public void setRole(UserRole role) {
        this.role = role != null ? role : UserRole.USER;
    }
}